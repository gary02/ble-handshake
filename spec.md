Project Handoff: BLE 协议与安全流程交互式演示应用


1. 任务目标 (Objective)

构建一个单页交互式 Web 演示应用（Interactive Visualizer），用于向开发者和学习者直观展示 BLE（低功耗蓝牙）核心生命周期与协议栈架构关系。
核心覆盖以下 4 个阶段与 3 个协议层的动态协作：
• 核心阶段：连接（Connection） -> LESC 安全配对（Pairing） -> 绑定（Bonding） -> 自动回连（Auto-Reconnection）。
• 协议层级：GAP（通用访问规范）、SMP（安全管理层，含 LESC）、ATT/GATT（属性协议）。

2. 核心领域知识与状态机规范 (Domain Logic & State Machine)

Agent 在实现动画与步骤逻辑时，必须严格遵循以下 BLE 协议事实：

2.1 协议栈分层（双端对称架构）

界面需左右对称展示 Central（中心设备，如手机） 与 Peripheral（外围设备，如智能门锁/传感器），每端包含从上到下的协议层：
1. App / GATT 层：业务请求发起方与特征值（Characteristic）存储方。
2. GAP 层：控制广播（Advertising）、扫描（Scanning）、物理连接（CONNECT_IND）以及安全等级策略（Security Mode & Level）。
3. ATT 层：负责具体数据读写（Read/Write Request），也是安全权限检查的“守门员”（权限不足时返回 Insufficient Authentication 错误码）。
4. SMP 层（含 LESC）：安全管理器。执行 LESC（LE Secure Connections）配对算法，通过 ECDH（P-256 椭圆曲线） 协商密钥。
5. NVS / Key Store（非易失性存储）：用于持久化保存绑定生成的 LTK（长期密钥） 和 IRK（身份解析密钥）。

2.2 四大核心交互场景（Scenario 切换）


场景一：基础连接与明文通信 (Connection Only)

• Step 1：Peripheral 通过 GAP 发送广播包（Advertising）。
• Step 2：Central 扫描到设备，通过 GAP 发送 CONNECT_IND 建立链路。
• Step 3：链路处于明文状态（Security Mode 1, Level 1），Central 通过 ATT 直接读取无权限限制的特征值，通信成功。
• 状态变化：Connected = true, Encrypted = false, Bonded = false。

场景二：ATT 触发 LESC 安全配对与绑定 (LESC Pairing & Bonding)

• Step 1（触发导火索）：在已连接状态下，Central 尝试通过 ATT 读取受保护特征值（如开锁指令/心率数据）。
• Step 2（安全拦截）：Peripheral 的 ATT 层检查权限不足，拒绝请求并返回错误码 Insufficient Authentication。
• Step 3（能力交换）：Central 的 GAP 策略通知 SMP 层启动配对，双方交换 Pairing Request / Response，协商开启 SC=1（LESC）和 Bonding=1。
• Step 4（ECDH 公钥交换）：双方各自生成公私钥对，在空中仅交换公钥（Public Key），各自在本地独立计算出相同的共享密钥 DHKey 并推导出 LTK（强调：LTK 不在空中传输，抗被动窃听）。
• Step 5（身份认证 - 防 MITM）：支持切换认证方式演示（默认 Numeric Comparison 数字比对，双端屏幕同时显示 6 位数字 e.g., 482910 供用户点击确认；可选切换 Passkey Entry 或 Just Works）。
• Step 6（链路加密与持久化绑定）：使用 LTK 加密链路（升级至 Mode 1, Level 4）；因 Bonding=1，双方将 LTK 和 IRK 写入各自的 NVS 存储区。
• Step 7（恢复业务通信）：Central 自动重发 Step 1 的 ATT 读取请求，在加密通道内成功获取数据。

场景三：断线后的后台自动回连 (Auto-Reconnection with Bonding)

• 前置条件：NVS 存储区已存在 LTK 与 IRK，当前处于断开状态（Connected = false）。
• Step 1（隐私识别）：Peripheral 开启随机 MAC 地址广播；Central 后台扫描，利用本地保存的 IRK 成功解析并认出目标设备。
• Step 2（自动发起连接）：Central 无需用户手动点击，自动通过 GAP 发送 CONNECT_IND 重建连接。
• Step 3（跳过配对，直接加密）：双方跳过耗时的 SMP 配对与弹窗确认流程，直接从 NVS 取出已保存的 LTK 启动链路加密。
• Step 4（秒级业务读写）：链路直接进入加密状态，ATT 正常收发数据。

场景四：异常排查模拟 —— 单端清除绑定信息 (Bonding Mismatch Error)

• 前置条件：模拟“用户在手机系统设置里点击了‘忽略此设备’（清空 Central 端 LTK），但外设端仍保留旧 LTK”的常见开发故障。
• 流程表现：重新连接并尝试加密时，因双方密钥不匹配，触发 PIN or Key Missing 报错并断开连接，提示开发者需双端同步清除绑定信息。

3. UI/UX 与交互设计要求 (Design & Interaction Specs)

1. 视觉布局（三栏/上下结构）：
	• 顶部控制栏：场景选择器（上述 4 个场景）、播放控制（上一步、下一步、自动播放/暂停、重置状态）、LESC 认证方式下拉框（Numeric Comparison / Passkey / Just Works）。
	• 中央主舞台（SVG / Canvas 协议栈动态图）：
		• 左侧：Central（手机）协议栈分层卡片 + 密钥库状态面板（实时显示 LTK: Empty / 0x8A9F...、IRK: Empty / 0x3C12...）。
		• 中间：空中信道（Air Interface），展示数据包胶囊（Packet Pill）沿着具体协议层之间飞行的平滑动画（区分明文包与带锁加密包）。
		• 右侧：Peripheral（外设）协议栈分层卡片 + 密钥库状态面板。
	• 底部/侧边解说面板：
		• 当前步骤的通俗原理解析（例如解释为什么 ATT 报错会唤醒 SMP）。
		• 实时协议日志流（模拟 HCI / Sniffer 抓包简报，标注 GAP / ATT / SMP 标签）。
2. 交互细节：
	• 当演示运行到 Numeric Comparison（数字比对） 步骤时，界面中央弹出双端 6 位数字确认卡片，允许用户点击“确认匹配”以继续流程，增强参与感。
	• 点击任意协议层模块（如点击 SMP 或 ATT），可高亮显示该层职责说明卡片。
