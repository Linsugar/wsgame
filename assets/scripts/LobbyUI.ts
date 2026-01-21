import { _decorator, Component, Label, EditBox, Button, Node, Sprite, Color } from 'cc';
import { NetworkManager } from './NetworkManager';
import { RopePlayer } from './RopePlayer';
const { ccclass, property } = _decorator;

@ccclass('LobbyUI')
export class LobbyUI extends Component {

    // === 大厅组件 ===
    @property(Button)
    btnCreate: Button = null;
    @property(Button)
    btnJoin: Button = null;
    @property(EditBox)
    inputRoomId: EditBox = null;
    @property(EditBox)
    inputNicknameCreate: EditBox = null;  // 创建房间时的昵称输入
    @property(EditBox)
    inputNicknameJoin: EditBox = null;    // 加入房间时的昵称输入

    // === 游戏区域组件 ===
    @property(Button)
    btnQuit: Button = null;
    @property(Button)
    btnRock: Button = null;
    @property(Button)
    btnScissors: Button = null;
    @property(Button)
    btnPaper: Button = null;

    @property(Node)
    gameMap: Node = null;

    // === 显示组件 ===
    @property(Label)
    statusLabel: Label = null;
    @property(Label)
    scoreLabel: Label = null;
    @property(Label)
    modeLabel: Label = null;
    
    // === 【新增】比分方块显�?===
    @property([Node])
    myScoreBlocks: Node[] = [];      // 我的比分方块数组
    @property([Node])
    opScoreBlocks: Node[] = [];      // 对手的比分方块数�?
    
    // === 【新增】绳子玩家组�?===
    @property(RopePlayer)
    myRopePlayer: RopePlayer = null;
    @property(RopePlayer)
    opRopePlayer: RopePlayer = null;
    
    // === 【新增】面板切�?===
    @property(Node)
    lobbyPanel: Node = null;         // 大厅面板
    @property(Node)
    gamePanel: Node = null;          // 游戏面板

    myScore: number = 0;
    opScore: number = 0;
    targetWins: number = 2;
    gameOverNode: Node | null = null;
    opponentUserId: string = "";

    private myUserId: string = "user_" + Date.now() + "_" + Math.floor(Math.random() * 10000);
    private myNickname: string = "";  // 【新增】玩家昵�?
    private hasPlayerMadeChoice: boolean = false; // 标记我是否已经出�?

    start() {
        this.btnCreate.node.on('click', this.onCreateClick, this);
        this.btnJoin.node.on('click', this.onJoinClick, this);
        this.btnQuit.node.on('click', this.onQuitClick, this);

        this.btnRock.node.on('click', () => this.sendChoice(0), this);
        this.btnScissors.node.on('click', () => this.sendChoice(1), this);
        this.btnPaper.node.on('click', () => this.sendChoice(2), this);

        this.btnQuit.node.active = false;
        this.gameMap.active = false;
        this.setGameButtonsActive(false);

        // 初始化状态文�?
        if(this.statusLabel) this.statusLabel.string = "";
        if(this.scoreLabel) this.scoreLabel.string = "";
        if(this.modeLabel) this.modeLabel.string = "";
        
        // 初始化面板显�?
        if (this.lobbyPanel) this.lobbyPanel.active = true;
        if (this.gamePanel) this.gamePanel.active = false;
        
        // 【新增】自动连接服务器
        this.autoConnect();
    }
    
    // 【新增】自动连接服务器
    autoConnect() {
        NetworkManager.getInstance().connect(() => {
            console.log("🔌 已连接到服务�?);
        }, (data) => this.handleServerMessage(data));
    }

    sendChoice(choice: number) {
        if (this.hasPlayerMadeChoice) return; // 防止重复点击

        this.hasPlayerMadeChoice = true;
        console.log("🎮 我已出拳: " + ["石头", "剪刀", "�?][choice]);
        
        NetworkManager.getInstance().send("play_choice", { 
            user_id: this.myUserId, 
            x: choice 
        });

        // 出拳后隐藏按钮，显示等待
        this.setGameButtonsActive(false);
        this.updateStatus("�?等待对手出拳...");
    }

    handleServerMessage(data: any) {
        switch (data.type) {
            case "room_created":
                this.inputRoomId.string = data.data.room_id;
                console.log("�?房间创建成功，等待对�?..");
                this.enterRoom();
                break;

            case "join_success":
                const rid = data.data.room_id;
                if (rid) this.inputRoomId.string = rid;
                console.log(`�?已加入房�? ${rid}`);
                
                // 这里的玩家列表只作为日志记录
                if (data.data.players && Array.isArray(data.data.players)) {
                    console.log(`房间里有: ${data.data.players.length} 人`);
                }
                
                this.enterRoom();
                break;

            case "client_joined":
                console.log(`👤 玩家 ${data.data.user_id} 加入了`);
                // 【新增】记录对�?ID
                if (data.data.user_id !== this.myUserId) {
                    this.opponentUserId = data.data.user_id;
                }
                break;

            // === 【新增】处理游戏开始信�?===
            case "game_start":
                console.log("🚀 收到开始指令！");
                
                // 【新增】接收目标胜场数
                if (data.data.target_wins) {
                    this.targetWins = data.data.target_wins;
                    this.updateModeLabel();
                    
                    // 设置绳子玩家的最大生命�?
                    if (this.myRopePlayer) {
                        this.myRopePlayer.setMaxLives(this.targetWins);
                    }
                    if (this.opRopePlayer) {
                        this.opRopePlayer.setMaxLives(this.targetWins);
                    }
                }
                
                this.startCountdown(3);
                break;

            // === 【新增】处理对手已出拳 ===
            case "player_made_choice":
                const who = data.data.user_id;
                if (who !== this.myUserId) {
                    console.log("⚠️ 对手已经出拳了！正在等你...");
                    this.updateStatus("�?对手已出拳，请快出！");
                    
                    // 如果我自己还没出拳，按钮保持显示，催促我快点�?
                    if (!this.hasPlayerMadeChoice) {
                        this.setGameButtonsActive(true);
                    }
                }
                break;

            case "round_result":
                console.log("🔔 收到最终结�?..");
                this.unscheduleAllCallbacks();
                const winner = data.data.winner;
                const scores = data.data.scores;
                
                // 【新增】更新分�?
                if (scores) {
                    this.updateScores(scores);
                }
                
                // 【新增】割绳子动画
                if (winner !== "draw") {
                    if (winner === this.myUserId) {
                        // 我赢了，对手的绳子被�?
                        if (this.opRopePlayer) {
                            this.opRopePlayer.cutRope();
                        }
                    } else {
                        // 我输了，我的绳子被割
                        if (this.myRopePlayer) {
                            this.myRopePlayer.cutRope();
                        }
                    }
                }
                
                // 恢复状�?
                this.hasPlayerMadeChoice = false;
                
                if (winner === "draw") {
                    console.log(`🤝 平局！`);
                    this.updateStatus("平局！即将开始下一局...");
                } else if (winner === this.myUserId) {
                    console.log(`🎉 你赢了这一轮！`);
                    this.updateStatus("你赢了这一轮！");
                } else {
                    console.log(`💔 你输了这一�?..`);
                    this.updateStatus("这局输了...");
                }

                // 2秒后重新开�?
                this.scheduleOnce(() => {
                    this.updateStatus("请出�?);
                    this.hasPlayerMadeChoice = false;
                    this.setGameButtonsActive(true);
                }, 2);
                break;
            
            // === 【新增】处理游戏结�?===
            case "game_over":
                console.log("🏆 游戏结束�?);
                this.unscheduleAllCallbacks();
                const finalWinner = data.data.winner;
                const finalScores = data.data.scores;
                
                if (finalScores) {
                    this.updateScores(finalScores);
                }
                
                if (finalWinner === this.myUserId) {
                    this.updateStatus("🏆 你赢了整场比赛！");
                    console.log("🏆 恭喜！你赢得了最终胜利！");
                } else {
                    this.updateStatus("😢 你输了整场比�?..");
                    console.log("😢 很遗憾，对手获得了胜�?);
                }
                
                // 隐藏出拳按钮
                this.setGameButtonsActive(false);
                break;
        }
    }

    // === 【新增】倒计时逻辑 ===
    startCountdown(seconds: number) {
        this.setGameButtonsActive(false); // 倒计时时禁止点击
        this.updateStatus(`游戏即将开�? ${seconds}`);

        let count = seconds;
        
        // 使用 Cocos �?schedule 每秒执行一�?
        this.schedule(() => {
            count--;
            if (count > 0) {
                this.updateStatus(`游戏即将开�? ${count}`);
            } else {
                this.updateStatePlaying(); // 倒计时结束，进入出拳环节
                this.unscheduleAllCallbacks(); // 清除计时�?
            }
        }, 1, seconds - 1, 1); // 延迟1s开�? 重复seconds-1�? 间隔1s
    }

    updateStatePlaying() {
        console.log("--------- 开始出拳！ ---------");
        this.updateStatus("请出拳！");
        this.setGameButtonsActive(true);
    }

    // 辅助：更新中间的大文字状�?
    updateStatus(text: string) {
        if (this.statusLabel) {
            this.statusLabel.string = text;
        }
    }
    
    // 【新增】更新比分显�?
    updateScores(scores: any) {
        // scores 是一个对象，key �?userID，value 是分�?
        this.myScore = scores[this.myUserId] || 0;
        
        // 找到对手的分�?
        for (let uid in scores) {
            if (uid !== this.myUserId) {
                this.opScore = scores[uid] || 0;
                break;
            }
        }
        
        // 更新文字显示
        if (this.scoreLabel) {
            this.scoreLabel.string = `�?${this.myScore} : ${this.opScore} 对手`;
        }
        
        // 【新增】更新比分方块显�?
        this.updateScoreBlocks();
        
        console.log(`📊 当前比分: �?${this.myScore} : ${this.opScore} 对手`);
    }
    
    // 【新增】更新比分方块的颜色
    updateScoreBlocks() {
        // 更新我的比分方块
        for (let i = 0; i < this.myScoreBlocks.length; i++) {
            const block = this.myScoreBlocks[i];
            if (!block) continue;
            
            const sprite = block.getComponent(Sprite);
            if (sprite) {
                if (i < this.myScore) {
                    // 赢了的方块变绿色
                    sprite.color = new Color(76, 175, 80, 255); // #4caf50
                } else {
                    // 未赢的方块保持灰�?
                    sprite.color = new Color(224, 224, 224, 255); // #e0e0e0
                }
            }
        }
        
        // 更新对手的比分方�?
        for (let i = 0; i < this.opScoreBlocks.length; i++) {
            const block = this.opScoreBlocks[i];
            if (!block) continue;
            
            const sprite = block.getComponent(Sprite);
            if (sprite) {
                if (i < this.opScore) {
                    sprite.color = new Color(76, 175, 80, 255);
                } else {
                    sprite.color = new Color(224, 224, 224, 255);
                }
            }
        }
    }
    
    // 【新增】更新模式显�?
    updateModeLabel() {
        if (this.modeLabel) {
            const totalRounds = this.targetWins * 2 - 1;
            this.modeLabel.string = `${totalRounds}局${this.targetWins}胜`;
        }
    }

    enterRoom() {
        // 隐藏大厅面板，显示游戏面�?
        if (this.lobbyPanel) this.lobbyPanel.active = false;
        if (this.gamePanel) this.gamePanel.active = true;
        
        // 进房间时不直接显示按钮，�?game_start 信号
        this.setGameButtonsActive(false);
        this.updateStatus("等待对手加入...");
        
        // 初始化比分显�?
        if (this.scoreLabel) {
            this.scoreLabel.string = "�?0 : 0 对手";
        }
        
        // 初始化比分方�?
        this.updateScoreBlocks();
    }

    setGameButtonsActive(isActive: boolean) {
        this.btnRock.node.active = isActive;
        this.btnScissors.node.active = isActive;
        this.btnPaper.node.active = isActive;
    }

    // 网络连接部分保持不变
    onConnectClick() {
        NetworkManager.getInstance().connect(() => {
            console.log("🔌 连接成功�?);
            this.btnConnect.interactable = false;
        }, (data) => this.handleServerMessage(data));
    }

    onCreateClick() {
        // 获取昵称
        if (this.inputNicknameCreate) {
            this.myNickname = this.inputNicknameCreate.string.trim();
        }
        
        if (!this.myNickname) {
            console.log("⚠️ 请输入昵�?);
            return;
        }
        
        NetworkManager.getInstance().send("create_room", { 
            user_id: this.myUserId,
            nickname: this.myNickname
        });
    }

    onJoinClick() {
        const rid = this.inputRoomId.string.trim();
        
        // 获取昵称
        if (this.inputNicknameJoin) {
            this.myNickname = this.inputNicknameJoin.string.trim();
        }
        
        if (!rid) { 
            console.log("⚠️ 请输入房间号"); 
            return; 
        }
        
        if (!this.myNickname) {
            console.log("⚠️ 请输入昵�?);
            return;
        }
        
        NetworkManager.getInstance().send("join_room", { 
            user_id: this.myUserId, 
            room_id: rid,
            nickname: this.myNickname
        });
    }

    onQuitClick() {
        window.location.reload();
    }
}
