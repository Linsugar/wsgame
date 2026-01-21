package main

import (
	"encoding/json"
	"log"
	"net/http"
	"sync"

	"github.com/google/uuid"
	"github.com/gorilla/websocket"
)

// --- 1. 数据结构定义 ---

type ClientRequest struct {
	Action string  `json:"action"`
	UserID string  `json:"user_id"`
	RoomID string  `json:"room_id"`
	X      float64 `json:"x"`
	Y      float64 `json:"y"`
}

type ServerResponse struct {
	Type string      `json:"type"`
	Data interface{} `json:"data"`
}

type Room struct {
	ID      string
	HostID  string
	Clients map[*websocket.Conn]string
	mu      sync.Mutex
	Choices map[string]int
	Scores  map[string]int // 【新增】记录每个玩家的胜场数
	TargetWins int          // 【新增】目标胜场数（2=三局两胜，3=五局三胜）
}

type RoomManager struct {
	mu    sync.RWMutex
	rooms map[string]*Room
}

var GlobalRoomManager = &RoomManager{
	rooms: make(map[string]*Room),
}

var upgrader = websocket.Upgrader{
	ReadBufferSize:  1024,
	WriteBufferSize: 1024,
	CheckOrigin: func(r *http.Request) bool {
		return true
	},
}

// --- 2. WebSocket 核心处理 ---

func handleWebSocket(w http.ResponseWriter, r *http.Request) {
	conn, err := upgrader.Upgrade(w, r, nil)
	if err != nil {
		log.Println("连接升级失败:", err)
		return
	}
	// 注意：这里暂时不 defer conn.Close()

	log.Println("新客户端连接:", conn.RemoteAddr())

	for {
		_, message, err := conn.ReadMessage()
		if err != nil {
			log.Println("读取错误或断开:", err)
			break
		}

		var req ClientRequest
		if err := json.Unmarshal(message, &req); err != nil {
			log.Println("JSON解析失败")
			continue
		}

		switch req.Action {
		case "create_room":
			handleCreateRoom(conn, &req)
		case "join_room":
			handleJoinRoom(conn, &req)
		case "play_choice":
			handlePlayChoice(conn, &req)
		case "move": // 保留以防报错
			handleRoomAction(conn, &req)
		default:
			sendError(conn, "未知指令")
		}
	}
}

func handleCreateRoom(conn *websocket.Conn, req *ClientRequest) {
	roomID := "ROOM_" + uuid.New().String()
	GlobalRoomManager.mu.Lock()
	newRoom := &Room{
		ID:         roomID,
		HostID:     req.UserID,
		Clients:    make(map[*websocket.Conn]string),
		Choices:    make(map[string]int),
		Scores:     make(map[string]int),
		TargetWins: 2, // 默认三局两胜
	}
	GlobalRoomManager.rooms[roomID] = newRoom
	GlobalRoomManager.mu.Unlock()

	log.Println("房间已创建:", roomID)
	joinRoomInternal(newRoom, conn, req.UserID)
}

func handleJoinRoom(conn *websocket.Conn, req *ClientRequest) {
	GlobalRoomManager.mu.RLock()
	room, exists := GlobalRoomManager.rooms[req.RoomID]
	GlobalRoomManager.mu.RUnlock()

	if !exists {
		sendError(conn, "房间不存在")
		return
	}
	joinRoomInternal(room, conn, req.UserID)
}

// --- 核心逻辑修改 ---

func joinRoomInternal(room *Room, conn *websocket.Conn, userID string) {
	room.mu.Lock()

	// 收集旧玩家
	existingPlayers := make([]string, 0, len(room.Clients))
	for _, uid := range room.Clients {
		existingPlayers = append(existingPlayers, uid)
	}

	// 加入新玩家
	room.Clients[conn] = userID
	clientCount := len(room.Clients) // 记录当前人数
	room.mu.Unlock()

	log.Println("用户加入房间:", userID, "当前人数:", clientCount)

	// 1. 告诉新玩家加入成功
	sendData(conn, "join_success", map[string]interface{}{
		"room_id": room.ID,
		"players": existingPlayers,
	})

	// 2. 广播有人加入
	broadcastToRoom(room, ServerResponse{
		Type: "client_joined",
		Data: map[string]string{"user_id": userID},
	})

	// 3. 【新增】如果人数够了(假设是2人)，自动发送开始游戏指令
	if clientCount == 2 {
		// 初始化新玩家的分数
		room.mu.Lock()
		if _, exists := room.Scores[userID]; !exists {
			room.Scores[userID] = 0
		}
		room.mu.Unlock()
		
		broadcastToRoom(room, ServerResponse{
			Type: "game_start",
			Data: map[string]interface{}{
				"msg":        "游戏即将开始，准备倒计时！",
				"target_wins": room.TargetWins,
			},
		})
	}
}

// 【修复版】处理出拳逻辑 - 防止死锁并完善流程
func handlePlayChoice(conn *websocket.Conn, req *ClientRequest) {
	// 1. 找房间
	var targetRoom *Room
	GlobalRoomManager.mu.RLock()
	for _, room := range GlobalRoomManager.rooms {
		if _, ok := room.Clients[conn]; ok {
			targetRoom = room
			break
		}
	}
	GlobalRoomManager.mu.RUnlock()
	if targetRoom == nil {
		sendError(conn, "你不在房间里")
		return
	}
	choice := int(req.X)
	
	log.Printf("【收到出拳】玩家=%s, 选择=%d", req.UserID, choice)
	
	// 2. 加锁并记录选择
	targetRoom.mu.Lock()
	targetRoom.Choices[req.UserID] = choice

	// 记录当前有多少人出拳了
	currentCount := len(targetRoom.Choices)
	log.Printf("【当前状态】房间内已出拳人数=%d", currentCount)

	// 3. 【关键修复】如果人数凑齐了，立刻把数据拿出来，并清空记事本
	// 这样就算有并发请求进来，看到记事本也是空的，就不会重复处理了
	var winnerID string
	var p1, p2 int

	if currentCount == 2 {
		// 【修复】明确提取两个玩家的数据，不依赖 map 遍历顺序
		var player1ID, player2ID string
		var choice1, choice2 int
		
		i := 0
		for uid, c := range targetRoom.Choices {
			if i == 0 {
				player1ID = uid
				choice1 = c
			} else {
				player2ID = uid
				choice2 = c
			}
			i++
		}
		
		log.Printf("【对战信息】玩家1=%s 出了%d, 玩家2=%s 出了%d", player1ID, choice1, player2ID, choice2)
		
		// 判定逻辑：0=石头, 1=剪刀, 2=布
		if choice1 == choice2 {
			winnerID = "draw"
			log.Printf("【判定结果】平局")
		} else if (choice1 == 0 && choice2 == 1) || // 石头赢剪刀
			      (choice1 == 1 && choice2 == 2) || // 剪刀赢布
			      (choice1 == 2 && choice2 == 0) {  // 布赢石头
			winnerID = player1ID
			log.Printf("【判定结果】玩家1(%s)赢", player1ID)
		} else {
			winnerID = player2ID
			log.Printf("【判定结果】玩家2(%s)赢", player2ID)
		}
		
		// 记录用于返回给客户端
		p1 = choice1
		p2 = choice2
		
		// 立刻清空，防止死锁和重复
		targetRoom.Choices = make(map[string]int)
		log.Printf("【清空选择】准备下一轮")
	}
	targetRoom.mu.Unlock() // 解锁
	// 4. 广播“已出拳”通知（先通知动作快一点）
	broadcastToRoom(targetRoom, ServerResponse{
		Type: "player_made_choice",
		Data: map[string]string{"user_id": req.UserID},
	})
	// 5. 如果人数够2人，广播最终结果
	if currentCount == 2 {
		// 【新增】如果不是平局，更新分数
		var gameOver bool
		var finalWinner string
		var allScores map[string]int
		
		if winnerID != "draw" {
			targetRoom.mu.Lock()
			targetRoom.Scores[winnerID]++
			
			// 复制分数用于广播
			allScores = make(map[string]int)
			for uid, score := range targetRoom.Scores {
				allScores[uid] = score
			}
			
			// 检查是否有人达到目标胜场
			if targetRoom.Scores[winnerID] >= targetRoom.TargetWins {
				gameOver = true
				finalWinner = winnerID
			}
			targetRoom.mu.Unlock()
		} else {
			// 平局时也要发送当前分数
			targetRoom.mu.Lock()
			allScores = make(map[string]int)
			for uid, score := range targetRoom.Scores {
				allScores[uid] = score
			}
			targetRoom.mu.Unlock()
		}
		
		// 广播回合结果
		broadcastToRoom(targetRoom, ServerResponse{
			Type: "round_result",
			Data: map[string]interface{}{
				"winner": winnerID,
				"scores": allScores,
			},
		})
		
		// 【新增】如果游戏结束，广播游戏结束消息
		if gameOver {
			log.Printf("【游戏结束】最终胜者=%s", finalWinner)
			broadcastToRoom(targetRoom, ServerResponse{
				Type: "game_over",
				Data: map[string]interface{}{
					"winner": finalWinner,
					"scores": allScores,
				},
			})
		}
	}
}
func handleRoomAction(conn *websocket.Conn, req *ClientRequest) {
	var targetRoom *Room
	GlobalRoomManager.mu.RLock()
	for _, room := range GlobalRoomManager.rooms {
		if _, ok := room.Clients[conn]; ok {
			targetRoom = room
			break
		}
	}
	GlobalRoomManager.mu.RUnlock()

	if targetRoom != nil {
		broadcastToRoom(targetRoom, ServerResponse{
			Type: "player_moved",
			Data: map[string]interface{}{"user_id": req.UserID, "x": req.X, "y": req.Y},
		})
	}
}

func broadcastToRoom(room *Room, msg ServerResponse) {
	room.mu.Lock()
	defer room.mu.Unlock()
	msgBytes, _ := json.Marshal(msg)
	for client := range room.Clients {
		err := client.WriteMessage(websocket.TextMessage, msgBytes)
		if err != nil {
			log.Println("广播写入失败:", err)
		}
	}
}

func sendData(conn *websocket.Conn, msgType string, data interface{}) {
	resp := ServerResponse{Type: msgType, Data: data}
	conn.WriteJSON(resp)
}

func sendError(conn *websocket.Conn, msg string) {
	sendData(conn, "error", msg)
}

func main() {
	http.HandleFunc("/ws", handleWebSocket)
	log.Println("服务器启动 :8080")
	err := http.ListenAndServe(":8080", nil)
	if err != nil {
		log.Fatal("启动失败: ", err)
	}
}
