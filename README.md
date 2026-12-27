# Poster Studio Local

**0.4.0 跨平台桌面预览版** · Windows x64 和 macOS Apple Silicon 共用同一套编辑器。安装后直接打开应用即可操作，无需启动浏览器、登录、启动本地站点或连接云服务。界面中的 v2.6.0 表示编辑器和本机桥的兼容版本。

## 安装和使用

| 平台 | 安装 |
| --- | --- |
| Windows x64 | 运行 `PosterStudioLocal-0.4.0-Windows-x64-Setup.exe`，安装到当前用户目录。从开始菜单打开 Poster Studio Local。未做代码签名。 |
| macOS Apple Silicon | 打开 `PosterStudioLocal-0.4.0-macOS-arm64.dmg`，拖到“应用程序”。使用本地签名，未做 Apple 公证。 |

源码仓库不包含安装包。使用 Node.js 24 及以上版本，进入 [Desktop](Desktop) 后按顺序构建。首次获取依赖与可选模型需要网络，运行时资源随应用提供。

```sh
cd Desktop
npm ci
npm run models
npm run build
npm run check
npm start
```

- 在 macOS arm64 上运行 `npm run package -- darwin` 生成 DMG。在 Windows x64 上把 NSIS 3 的 `makensis` 加入 PATH，再运行 `npm run package -- win32`。输出位于仓库的 `dist`。测试会在当前目录新建隔离的工作区和报告目录，需已登录桌面。
- “我的模板”初始为空，分类只显示“全部”。打开“新建设计”可从空白画板、已有工程、设计 JSON 或分层 PSD 开始。导入已有文件时请保留原稿。
- 在同一窗口切换我的设计、RAW 处理、收藏、素材库、经验库与批量制作。文字和组件预设保留分类和缩略图。按图层类型切换右栏属性、样式、调整与人像。Code 使用独立工作线程。PSD 导入和导出均在本机完成。
- 保存会写入应用专属的本地工作区。用“更多操作 → 另存为工程文件”导出含已引用图片的 `.poster`，跨设备请另行备份原始 RAW、字体、素材目录、工具库及经验库。本版不附带同步、远程模板、账号后台或外部图片编辑器入口。关闭应用前请确认状态显示已保存。
- 可选的本机辅助进程只在客户端主动调用后配对。接入说明见 [MCP](docs/MCP.md)。用户自行选择的外部客户端可能联网，授权前请检查共享范围。
- 查看 [验证范围和限制](docs/Verification.md)、[实现位置](docs/feature-map.md) 和 [第三方许可](docs/ThirdParty.md)。本项目原创部分按 [MIT](LICENSE) 发布。
