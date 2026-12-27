# 本地版功能地图

## 0.4.0 桌面应用

| 操作 | 实现和数据 | 验证 |
| --- | --- | --- |
| 启动、模板与导航 | Desktop/main.cjs 从包内加载界面，src/main.tsx 打开应用存储，src/App.tsx 提供本机路由 | 空模板、收藏、素材、经验与批量页面 |
| 新建、保存、恢复 | src/components/NewProject.tsx、src/services/portable.ts、localWorkspace.ts、directory.ts 与 src/recovery | 保存后重开、导出再读入、截断工程拒绝 |
| 工具与图层 | src/editor 下的 Editor、PresetPanel、Inspector、TextProperties、LayersPanel 与 src/stores | 六种文字、混合模式、图层新建、撤销和双主题 |
| 成品与图像 | src/canvas、src/psd、src/batch、src/portrait、src/advanced、src/raw 和 src/gpu | 检查分层 PSD、批量输出、调色后端和本机模型 |
| 本机助手与程序 | bridge、src/editor/localSession.ts、useLocalMcp.ts、program 与 schema | stdio 配对、工具运行和结果应用 |

路径相对 [Desktop](../Desktop)。自测从 check.cjs 和 src/verify.ts 进入，构建及平台打包见 [README](../README.md)。
