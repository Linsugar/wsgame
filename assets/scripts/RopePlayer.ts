import { _decorator, Component, Node, Sprite, Color, UITransform, Vec3, tween } from 'cc';
const { ccclass, property } = _decorator;

/**
 * 绳子玩家组件
 * 管理单个玩家的绳子和角色显示
 */
@ccclass('RopePlayer')
export class RopePlayer extends Component {
    @property(Node)
    rope: Node = null;           // 绳子节点
    
    @property(Node)
    character: Node = null;      // 角色节点
    
    @property(Sprite)
    ropeSprite: Sprite = null;   // 绳子的 Sprite
    
    private maxLives: number = 2;     // 最大生命值（三局两胜，最多输2次）
    private currentLives: number = 2; // 当前生命值
    private initialRopeHeight: number = 200; // 绳子初始高度
    
    start() {
        if (this.rope) {
            const transform = this.rope.getComponent(UITransform);
            if (transform) {
                this.initialRopeHeight = transform.contentSize.height;
            }
        }
    }
    
    /**
     * 设置最大生命值（根据游戏模式）
     */
    setMaxLives(lives: number) {
        this.maxLives = lives;
        this.currentLives = lives;
    }
    
    /**
     * 割绳子动画（输了一局）
     */
    cutRope() {
        if (this.currentLives <= 0) return;
        
        this.currentLives--;
        
        // 计算新的绳子高度
        const newHeight = this.initialRopeHeight * (this.currentLives / this.maxLives);
        
        if (this.currentLives > 0) {
            // 还有生命，绳子变短
            this.animateCut(newHeight);
        } else {
            // 生命耗尽，掉下去
            this.animateFall();
        }
    }
    
    /**
     * 割绳子的动画效果
     */
    private animateCut(newHeight: number) {
        if (!this.rope || !this.character) return;
        
        const ropeTransform = this.rope.getComponent(UITransform);
        const characterStartY = this.character.position.y;
        const dropDistance = this.initialRopeHeight - newHeight;
        
        // 绳子闪烁效果（割断的瞬间）
        const ropeSprite = this.rope.getComponent(Sprite);
        if (ropeSprite) {
            tween(ropeSprite)
                .to(0.1, { color: new Color(255, 100, 100, 255) })
                .to(0.1, { color: new Color(255, 255, 255, 255) })
                .start();
        }
        
        // 绳子缩短动画
        tween(ropeTransform)
            .to(0.3, { 
                contentSize: { width: ropeTransform.contentSize.width, height: newHeight }
            })
            .start();
        
        // 角色下落动画
        tween(this.character)
            .to(0.3, { position: new Vec3(this.character.position.x, characterStartY - dropDistance, 0) })
            .start();
    }
    
    /**
     * 掉落动画（游戏结束）
     */
    private animateFall() {
        if (!this.rope || !this.character) return;
        
        // 绳子消失
        tween(this.rope)
            .to(0.2, { scale: new Vec3(1, 0, 1) })
            .call(() => {
                this.rope.active = false;
            })
            .start();
        
        // 角色掉落并旋转
        tween(this.character)
            .parallel(
                tween().to(1.0, { position: new Vec3(this.character.position.x, -500, 0) }),
                tween().to(1.0, { angle: 360 })
            )
            .call(() => {
                this.character.active = false;
            })
            .start();
    }
    
    /**
     * 重置状态
     */
    reset() {
        this.currentLives = this.maxLives;
        
        if (this.rope) {
            this.rope.active = true;
            this.rope.setScale(1, 1, 1);
            const transform = this.rope.getComponent(UITransform);
            if (transform) {
                transform.setContentSize(transform.contentSize.width, this.initialRopeHeight);
            }
        }
        
        if (this.character) {
            this.character.active = true;
            this.character.setPosition(this.character.position.x, 0, 0);
            this.character.angle = 0;
        }
    }
}
