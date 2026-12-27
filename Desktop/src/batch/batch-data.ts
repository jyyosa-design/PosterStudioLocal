import type {BatchRow,BatchTable} from '@poster/design-schema';
import {BATCH_LIMITS} from '@poster/design-schema';

let rowSeq=0;
function nextRowId():string{rowSeq+=1;return `row-${rowSeq}`;}

function cellToString(value:unknown):string{
  if(value===null||value===undefined)return '';
  if(typeof value==='string')return value;
  if(typeof value==='number')return Number.isNaN(value)?'NaN':String(value);
  if(typeof value==='boolean')return value?'true':'false';
  if(typeof value==='bigint')return String(value);
  if(value instanceof Date)return Number.isNaN(value.getTime())?'':value.toISOString();
  if(typeof value==='object'){
    try{return JSON.stringify(value)??'';}catch{return '';}
  }
  return String(value);
}

function isBlankCell(value:unknown):boolean{
  return cellToString(value)==='';
}

function isEmptyRow(cells:unknown[]):boolean{
  if(!Array.isArray(cells)||cells.length===0)return true;
  return cells.every(isBlankCell);
}

function normalizeHeader(raw:unknown):string{
  return cellToString(raw).normalize('NFC').trim();
}

function byteLength(text:string):number{
  return new TextEncoder().encode(text).length;
}

function defineValues(columns:string[],cells:unknown[]):Record<string,string>{
  const values:Record<string,string>={};
  for(let c=0;c<columns.length;c++){
    const value=cellToString(cells[c]);
    if(value.length>BATCH_LIMITS.cellChars){
      throw new Error(`单元格超过 ${BATCH_LIMITS.cellChars} 字符限制`);
    }
    Object.defineProperty(values,columns[c],{value,enumerable:true,writable:true,configurable:true});
  }
  return values;
}

/** Build a BatchTable from raw spreadsheet cells. First row is the header. */
export function tableFromCells(cells:unknown[][]):BatchTable{
  if(!Array.isArray(cells)||cells.length===0){
    throw new Error('表格为空，缺少表头行');
  }
  const header=cells[0];
  if(!Array.isArray(header)||header.length===0){
    throw new Error('表格为空，缺少表头行');
  }
  const columns:string[]=[];
  const seen=new Set<string>();
  for(const raw of header){
    const name=normalizeHeader(raw);
    if(name==='')throw new Error('表头不能为空');
    if(name.length>BATCH_LIMITS.cellChars)throw new Error(`表头超过 ${BATCH_LIMITS.cellChars} 字符限制`);
    if(seen.has(name))throw new Error(`表头重复：${name}`);
    seen.add(name);
    columns.push(name);
  }
  if(columns.length>BATCH_LIMITS.columns){
    throw new Error(`列数超过 ${BATCH_LIMITS.columns} 限制`);
  }
  const dataRows:unknown[][]=[];
  for(let i=1;i<cells.length;i++){
    const row=cells[i];
    if(!Array.isArray(row))throw new Error(`第 ${i+1} 行不是有效的单元格数组`);
    dataRows.push(row);
  }
  while(dataRows.length>0&&isEmptyRow(dataRows[dataRows.length-1]))dataRows.pop();
  if(dataRows.length>BATCH_LIMITS.rows){
    throw new Error(`数据行数超过 ${BATCH_LIMITS.rows} 限制`);
  }
  const rows:BatchRow[]=[];
  for(let i=0;i<dataRows.length;i++){
    const rawRow=dataRows[i];
    if(rawRow.length>columns.length){
      throw new Error(`第 ${i+2} 行的列数超过表头列数`);
    }
    rows.push({id:nextRowId(),values:defineValues(columns,rawRow)});
  }
  const table:BatchTable={columns,rows};
  if(byteLength(JSON.stringify(table))>BATCH_LIMITS.jsonBytes){
    throw new Error('表格 JSON 超过 2MB 限制');
  }
  return table;
}

/**
 * Strict RFC 4180-style CSV tokenizer.
 * Supports quoted commas/newlines, "" escapes, CRLF/LF/CR, BOM.
 * Rejects unclosed quotes and stray quotes — never splits on bare commas inside quotes.
 */
function parseCsvCells(text:string):string[][]{
  const src=text.charCodeAt(0)===0xFEFF?text.slice(1):text;
  const rows:string[][]=[];
  let row:string[]=[];
  let field='';
  let inQuotes=false;
  let afterQuote=false;
  let fieldStarted=false;
  const pushField=():void=>{
    row.push(field);
    field='';
    fieldStarted=false;
    afterQuote=false;
  };
  const pushRow=():void=>{
    pushField();
    rows.push(row);
    row=[];
  };
  for(let i=0;i<src.length;i++){
    const ch=src[i];
    if(inQuotes){
      if(ch==='"'){
        if(src[i+1]==='"'){field+='"';i++;continue;}
        inQuotes=false;
        afterQuote=true;
        continue;
      }
      field+=ch;
      continue;
    }
    if(afterQuote){
      if(ch===','){pushField();continue;}
      if(ch==='\r'){
        pushRow();
        if(src[i+1]==='\n')i++;
        continue;
      }
      if(ch==='\n'){pushRow();continue;}
      throw new Error('CSV 引号字段结束后出现非法字符');
    }
    if(ch==='"'){
      if(fieldStarted)throw new Error('CSV 未加引号的字段中出现引号');
      inQuotes=true;
      fieldStarted=true;
      continue;
    }
    if(ch===','){pushField();continue;}
    if(ch==='\r'){
      pushRow();
      if(src[i+1]==='\n')i++;
      continue;
    }
    if(ch==='\n'){pushRow();continue;}
    field+=ch;
    fieldStarted=true;
  }
  if(inQuotes)throw new Error('CSV 存在未闭合的引号');
  if(afterQuote||fieldStarted||row.length>0)pushRow();
  return rows;
}

/** Parse CSV text into a BatchTable (header + rows). */
export function parseCsv(text:string):BatchTable{
  if(typeof text!=='string')throw new Error('CSV 内容必须是字符串');
  return tableFromCells(parseCsvCells(text));
}

function csvField(value:string):string{
  return /[",\r\n]/.test(value)?`"${value.replace(/"/g,'""')}"`:value;
}

function csvRow(fields:readonly string[]):string{
  return fields.map(csvField).join(',');
}

const EXAMPLE_COLUMNS=[
  '商品编号','商品名称','商品副标题','商品价格','商品原价','商品卖点','商品描述','商品主图','商品副图','品牌名称','活动标题','折扣信息'
] as const;

const EXAMPLE_PRODUCTS:ReadonlyArray<readonly [string,string,string,string]>=[
  ['轻奢真丝衬衫','春季新款 透气显瘦','桑蚕丝面料，亲肤垂坠','精选桑蚕丝，手感顺滑，适合通勤与约会穿着'],
  ['简约纯棉T恤','基础百搭 舒适透气','重磅纯棉，不易变形','A类纯棉面料，柔软透气，四季可穿'],
  ['高腰阔腿牛仔裤','显瘦遮肉 拉长腿型','高弹力牛仔，久坐不勒','经典水洗工艺，立体剪裁，轻松穿出大长腿'],
  ['轻薄防晒外套','UPF50+ 凉感科技','冰丝触感，轻若无物','专业防晒面料，通勤出游都能穿'],
  ['针织开衫','温柔慵懒 早晚温差','细腻针织，亲肤不扎','短款设计，搭配裙装裤装都出彩'],
  ['百褶半身裙','灵动飘逸 藏肉显瘦','垂坠褶皱，走动带风','中长款设计，优雅又日常'],
  ['修身西装外套','干练通勤 气场全开','立体肩线，利落剪裁','羊毛混纺，挺括有型'],
  ['休闲运动卫衣','柔软加绒 自在随性','摇粒绒内里，锁温保暖','落肩版型，运动休闲两相宜'],
  ['印花雪纺连衣裙','浪漫碎花 仙气十足','雪纺轻盈，飘逸灵动','收腰设计，勾勒优美曲线'],
  ['加绒保暖打底衫','双面磨毛 轻暖锁温','德绒发热纤维','贴身穿着，温暖不臃肿'],
  ['直筒休闲长裤','舒适腰头 不卡裆','四面弹力，活动自如','简约纯色，通勤休闲都能搭'],
  ['羊毛混纺大衣','挺括有型 保暖御寒','双面呢工艺，轻盈保暖','经典翻领，利落大气'],
  ['荷叶边衬衫','甜美减龄 细节加分','木耳边领口，精致温柔','微透质感，叠穿更出彩'],
  ['束脚运动裤','速干透气 自由伸展','弹力束脚，利落不拖沓','适合慢跑、瑜伽和日常出街'],
  ['亮片针织衫','派对吸睛 光影闪烁','细腻亮片，低调闪耀','内搭外穿都精致'],
  ['亚麻休闲裤','清爽透气 夏日首选','天然亚麻，吸湿排汗','宽松版型，自在惬意'],
  ['不规则半身裙','设计感剪裁 摩登个性','斜裁下摆，行走有型','搭配简约上衣就很出彩'],
  ['牛仔短外套','复古水洗 硬朗有型','经典做旧，越穿越有味道','短款长度，显高利器'],
  ['高领羊毛衫','细腻软糯 亲肤保暖','精纺羊毛，不起球','高领设计，修饰颈部线条'],
  ['印花短袖T恤','趣味图案 活力满分','活性印染，久洗不掉色','纯棉底布，舒适亲肤'],
  ['开叉包臀裙','性感开叉 步步生风','侧开叉设计，若隐若现','弹力面料，贴合曲线'],
  ['连帽冲锋衣','防风防泼水 户外必备','三层压胶，应对多变天气','可拆卸内胆，一衣三穿'],
  ['蕾丝拼接上衣','精致蕾丝 优雅加分','镂空花纹，细节考究','通勤约会都能穿'],
  ['工装休闲裤','多口袋设计 实用帅气','耐磨斜纹布，挺括有型','束脚设计，利落有精神'],
  ['真丝睡衣套装','云朵触感 安睡整晚','19姆米真丝，亲肤透气','精致滚边，居家也有仪式感'],
  ['加厚羽绒服','90白鸭绒 轻暖御寒','高蓬松度，锁温更强','防风防水面料，应对寒冬'],
  ['条纹长袖T恤','经典条纹 永不过时','纯棉针织，柔软亲肤','宽松版型，遮肉显瘦'],
  ['缎面半身裙','光泽质感 高级满分','醋酸缎面，垂坠顺滑','搭配衬衫针织都优雅'],
  ['连体休闲裤','一件出门 懒人福音','收腰设计，比例更好','面料垂坠，显瘦显高'],
  ['刺绣棒球服','街头潮酷 个性出挑','精致刺绣，立体有型','落肩袖型，舒适自在']
] as const;

/** UTF-8 BOM sample CSV: 12 Chinese product columns, 30 complete SKU rows. */
export function exampleBatchCsv():string{
  const lines:string[]=[];
  lines.push(csvRow(EXAMPLE_COLUMNS));
  for(let i=0;i<30;i++){
    const [name,subtitle,sellingPoint,description]=EXAMPLE_PRODUCTS[i];
    const sku=`SKU${String(i+1).padStart(3,'0')}`;
    const price=(129+i*13).toFixed(2);
    const original=(Number(price)*2).toFixed(2);
    lines.push(csvRow([
      sku,
      name,
      subtitle,
      price,
      original,
      sellingPoint,
      description,
      `${sku}.png`,
      `${sku}-2.png`,
      ['丝语','简白','南风','织间','岸芷'][i%5],
      '春日焕新季',
      `${[5,6,7,8][i%4]}折起`
    ]));
  }
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}
