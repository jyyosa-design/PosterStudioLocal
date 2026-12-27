# 0.4.0 桌面依赖与素材

- 应用使用 Electron 45.5.0，内置 Chromium、Node.js、React、Fabric、QuickJS、ag-psd、LibRaw 相关组件、ONNX Runtime、MediaPipe 及本地字体。版本与校验信息见 [依赖锁文件](../Desktop/package-lock.json)。运行时和第三方代码各自保留原许可。包内提供 Electron 与 Chromium 许可、依赖声明和 [编解码器等许可](../Desktop/notices)。图像液化算法的 MIT 署名随源码和应用保留。
- 主体分割和人脸检测使用可选的 U²-Net 小型模型与 Face Landmarker。来源和 SHA-256 在 [models.mjs](../Desktop/models.mjs)，取自公开分发包，模型不进入 Git。可预先在 Desktop/public/models 放入校验匹配的 subject.onnx、landmarks.task。跳过该步骤仍可构建，但依赖模型的处理不可用。外部降噪模型由用户按需载入。
- RAW 调色使用 LUMEN RAW 的部分算法与着色器，详见 [MIT 许可](../Desktop/notices/codecs/lumen-raw-MIT.txt)。
