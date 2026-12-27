# 0.4.0 桌面版本机 MCP

客户端启动桌面包中的 stdio 工具。macOS 使用包内的可执行文件，参数 `--mcp`。Windows 图形程序在部分客户端下不会传递标准输入输出，使用随包提供的 `PosterStudioMCP.cmd`，或按下表直接启动同一运行时。Windows 的安装目录默认为当前用户本地应用数据下的 Programs 目录，按客户端要求换成绝对路径。

| 系统 | command | args | env |
| --- | --- | --- | --- |
| macOS | `/Applications/Poster Studio Local.app/Contents/MacOS/Poster Studio Local` | `["--mcp"]` | 无 |
| Windows | 安装目录内的 `PosterStudioLocal.exe` | 安装目录内 `resources/app/mcp.mjs` 的绝对路径，单独一个参数 | 只为该客户端子进程设置 `ELECTRON_RUN_AS_NODE=1` |

1. 在客户端调用 `poster_get_capabilities` 获取临时配对码。打开应用的 AI 面板，在“本机配对码”粘贴并连接。
2. 在当前画板核对选择范围、预览、源码权限与操作方式，再提交任务。客户端在应用中预览改动，需要审阅的提案经用户接受后才会写入。完成后断开。
3. 通过本机回环接口进行一次性配对。工作区文件不会自动上传。客户端自身的联网、工具和模型权限由客户端管理。不要公开配对码、原片、项目私有字段或含个人信息的导出内容。
