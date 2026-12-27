import React from 'react';
import {Square,Play,Loader,FileArchive,TriangleAlert,RefreshCw,AlertCircle,Check,Ban,Download,Layers} from 'lucide-react';
import type {BatchSpec,Template,DesignDocument,BatchIssue} from '@poster/design-schema';
import type {BatchOutput,BatchProgress} from './batch-ui-contract';
export interface TemporaryOutputProps{
 spec:BatchSpec;template:Template|null;outputs:BatchOutput[];outputsStale:boolean;generating:boolean;canGenerate:boolean;genPhase:string;progress:BatchProgress|null;preflightGate:{errorRows:string[];total:number}|null;genError:string|null;zipError:string|null;zipBusy:boolean;zipName:string;goodOutputs:BatchOutput[];failedOutputs:BatchOutput[];pendingOutputs:BatchOutput[];errorRowCount:number;errorIssueCount:number;issues:BatchIssue[];
 cancelGenerate:()=>void;startGenerate:(validOnly:boolean)=>Promise<void>;setPreflightGate:(v:null)=>void;setGenError:(v:null)=>void;downloadZip:()=>Promise<void>;downloadOne:(output:BatchOutput)=>void;openInEditor:(name:string,design:DesignDocument)=>Promise<void>;setZipName:(value:string)=>void;
}
export function TemporaryBatchOutputPanel(props:TemporaryOutputProps){
 const{spec,template,outputs,outputsStale,generating,canGenerate,genPhase,progress,preflightGate,genError,zipError,zipBusy,zipName,goodOutputs,failedOutputs,pendingOutputs,errorRowCount,errorIssueCount,issues,cancelGenerate,startGenerate,setPreflightGate,setGenError,downloadZip,downloadOne,openInEditor,setZipName}=props;
 return (
            <div className="bw-pane-row">
              <div className="bw-col bw-col-main">
                <div className="bw-panel">
                  <div className="bw-toolbar">
                    <h3 style={{ margin: 0, fontSize: 13 }}>临时生成 · 仅本页保留</h3>
                    <span className="bw-badge">
                      {spec.format.toUpperCase()} · {spec.scale}x · {spec.rows.length} 行
                    </span>
                    {outputsStale && outputs.length > 0 && (
                      <span className="bw-badge bw-badge-warn">
                        <TriangleAlert size={11} aria-hidden />
                        结果已失效
                      </span>
                    )}
                    <div className="bw-grow" />
                    {generating ? (
                      <button type="button" className="bw-btn bw-btn-danger" onClick={cancelGenerate}>
                        <Square size={14} aria-hidden />
                        取消
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="bw-btn bw-btn-primary"
                        disabled={!canGenerate}
                        onClick={() => void startGenerate(false)}
                      >
                        <Play size={14} aria-hidden />
                        开始生成
                      </button>
                    )}
                    <button
                      type="button"
                      className="bw-btn"
                      disabled={generating || goodOutputs.length === 0 || outputsStale}
                      onClick={() => void downloadZip()}
                    >
                      {zipBusy ? <Loader size={14} className="bw-spin" aria-hidden /> : <FileArchive size={14} aria-hidden />}
                      下载 ZIP（{goodOutputs.length}）
                    </button>
                  </div>

                  {(genPhase === 'preflight' || genPhase === 'running') && progress && (
                    <div className="bw-progress" style={{ margin: '10px 12px 0' }}>
                      <div className="bw-progress-bar">
                        <div
                          className="bw-progress-fill"
                          style={{
                            width: `${progress.total > 0 ? Math.round((progress.done / progress.total) * 100) : 0}%`,
                          }}
                        />
                      </div>
                      <div className="bw-progress-meta">
                        <span>
                          {genPhase === 'preflight' ? '逐行检查' : '生成中'} {progress.done}/{progress.total}
                        </span>
                        <span>成功 {progress.success}</span>
                        <span>失败 {progress.failed}</span>
                        {progress.rowId && <span>当前 {progress.rowId}</span>}
                      </div>
                    </div>
                  )}

                  {preflightGate && (
                    <div className="bw-banner bw-banner-warn" style={{ margin: '10px 12px 0' }}>
                      <TriangleAlert size={15} aria-hidden />
                      <span>
                        预检发现 {preflightGate.errorRows.length} / {preflightGate.total} 行存在错误，不会被静默跳过。
                      </span>
                      <div className="bw-banner-actions">
                        <button type="button" className="bw-btn bw-btn-sm" onClick={() => setPreflightGate(null)}>
                          返回检查
                        </button>
                        <button
                          type="button"
                          className="bw-btn bw-btn-sm bw-btn-primary"
                          onClick={() => void startGenerate(true)}
                        >
                          仅生成有效项
                        </button>
                      </div>
                    </div>
                  )}

                  {genError && (
                    <div className="bw-banner bw-banner-err" style={{ margin: '10px 12px 0' }}>
                      <AlertCircle size={15} aria-hidden />
                      <span>{genError}</span>
                      <div className="bw-banner-actions">
                        <button type="button" className="bw-btn bw-btn-sm" onClick={() => setGenError(null)}>
                          关闭
                        </button>
                      </div>
                    </div>
                  )}

                  {zipError && (
                    <div className="bw-banner bw-banner-err" style={{ margin: '10px 12px 0' }}>
                      <AlertCircle size={15} aria-hidden />
                      <span>ZIP 打包失败：{zipError}</span>
                      <div className="bw-banner-actions">
                        <button
                          type="button"
                          className="bw-btn bw-btn-sm"
                          onClick={() => void downloadZip()}
                          disabled={zipBusy}
                        >
                          <RefreshCw size={12} aria-hidden />
                          重试
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="bw-panel-body">
                    {outputs.length === 0 ? (
                      <div className="bw-empty">
                        <Play aria-hidden />
                        {template && spec.rows.length > 0
                          ? '点击「开始生成」执行逐行预检后批量生成。生成结果保留至离开本页；草稿保存不包含结果持久化。'
                          : '请先完成模板与数据准备'}
                      </div>
                    ) : (
                      <div className="bw-out-list">
                        {outputs.map((o, i) => (
                          <div
                            key={`${o.rowId}-${i}`}
                            className={`bw-out-item${o.error ? ' bw-out-fail' : ''}${outputsStale ? ' bw-out-stale' : ''}`}
                          >
                            {o.thumbnail ? (
                              <img className="bw-out-thumb" src={o.thumbnail} alt="" />
                            ) : (
                              <div className="bw-out-thumb" aria-hidden />
                            )}
                            <span className="bw-out-name" title={o.filename}>
                              {o.filename}
                            </span>
                            {o.error ? (
                              <span className="bw-out-err" title={o.error}>
                                {o.error}
                              </span>
                            ) : o.blob ? (
                              <span className="bw-badge bw-badge-ok">
                                <Check size={11} aria-hidden />
                                成功
                              </span>
                            ) : (
                              <span className="bw-badge bw-badge-warn">
                                <Ban size={11} aria-hidden />
                                未生成
                              </span>
                            )}
                            <button
                              type="button"
                              className="bw-btn bw-btn-sm"
                              disabled={!o.blob || !!o.error || outputsStale}
                              onClick={() => downloadOne(o)}
                              title={outputsStale ? '结果已失效，请重新生成' : '下载'}
                            >
                              <Download size={12} aria-hidden />
                            </button>
                            <button
                              type="button"
                              className="bw-btn bw-btn-sm"
                              disabled={outputsStale}
                              onClick={() => void openInEditor(o.filename, o.design)}
                              title={outputsStale ? '结果已失效，请重新生成' : '在编辑器中打开'}
                            >
                              <Layers size={12} aria-hidden />
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>

              <div className="bw-col bw-col-side" style={{ maxWidth: 280 }}>
                <div className="bw-panel">
                  <div className="bw-panel-head">
                    <h3>汇总 / 异常</h3>
                  </div>
                  <div className="bw-panel-body" style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                    <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6 }}>
                      <span className="bw-badge bw-badge-ok">成功 {goodOutputs.length}</span>
                      <span className="bw-badge bw-badge-err">失败 {failedOutputs.length}</span>
                      {pendingOutputs.length>0&&<span className="bw-badge">未生成 {pendingOutputs.length}</span>}
                      <span className="bw-badge">错误行 {errorRowCount}</span>
                      <span className="bw-badge">规格错误 {errorIssueCount}</span>
                    </div>
                    <label className="bw-field-label">
                      <span>ZIP 名称</span>
                      <input
                        className="bw-input"
                        value={zipName}
                        disabled={generating}
                        onChange={(e) => setZipName(e.target.value)}
                      />
                    </label>
                    <div className="bw-hint">
                      ZIP 会打包成功生成的图片。草稿保存输入数据；图片仅保留到离开页面，请及时下载。
                    </div>
                    <div className="bw-divider" />
                    <div className="bw-hint">输入检查</div>
                    {issues.length === 0 ? (
                      <div className="bw-hint">无</div>
                    ) : (
                      <div className="bw-issue-list">
                        {issues.map((it, idx) => (
                          <div
                            key={`v-${idx}`}
                            className={`bw-issue ${it.severity === 'error' ? 'bw-issue-err' : 'bw-issue-warn'}`}
                          >
                            {it.severity === 'error' ? <AlertCircle size={12} aria-hidden /> : <TriangleAlert size={12} aria-hidden />}
                            <span>
                              {it.message} <code>{it.code}</code>
                              {it.elementId ? <code> · {it.elementId}</code> : null}
                            </span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </div>
 );
}
