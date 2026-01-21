import { _decorator } from 'cc';
const { ccclass } = _decorator;

@ccclass('NetworkManager')
export class NetworkManager {
    private static instance: NetworkManager = null;
    private ws: WebSocket = null;
    private url: string = "ws://localhost:8080/ws"; // Go 服务器地址

    public static getInstance(): NetworkManager {
        if (!this.instance) {
            this.instance = new NetworkManager();
        }
        return this.instance;
    }

    // 连接服务器
    public connect(onOpenCallback?: () => void, onMsgCallback?: (data: any) => void) {
        if (this.ws && (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING)) {
            console.log("已经连接或正在连接中");
            return;
        }

        this.ws = new WebSocket(this.url);
        console.log("正在连接服务器...");

        this.ws.onopen = (event) => {
            console.log("WebSocket 连接成功！");
            if (onOpenCallback) onOpenCallback();
        };

        this.ws.onmessage = (event) => {
            console.log("收到服务器消息:", event.data);
            try {
                const data = JSON.parse(event.data);
                if (onMsgCallback) onMsgCallback(data);
            } catch (e) {
                console.error("消息解析失败，原始数据:", event.data);
                console.error("错误详情:", e);
            }
        };

        this.ws.onerror = (event) => {
            console.error("WebSocket 错误:", event);
        };

        this.ws.onclose = (event) => {
            console.log("WebSocket 连接关闭");
            this.ws = null;
        };
    }

    // 发送消息封装
    public send(action: string, data: any = {}) {
        if (!this.ws || this.ws.readyState !== WebSocket.OPEN) {
            console.error("未连接到服务器，无法发送");
            return;
        }
        const payload = {
            action: action,
            ...data // 展开用户自定义数据
        };
        this.ws.send(JSON.stringify(payload));
    }
}
