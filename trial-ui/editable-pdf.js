/* Vector-text PDF export: images stay raster, while quotation text remains selectable. */
globalThis.EditableQuotePdf=(()=>{
 const W=595.28,H=841.89,M=12,blue=PDFLib.rgb(.06,.16,.34),line=PDFLib.rgb(.12,.15,.2),header=PDFLib.rgb(.76,.85,.92);
 const number=value=>new Intl.NumberFormat('vi-VN',{maximumFractionDigits:0}).format(Number(value)||0);
 const unitNumber=value=>new Intl.NumberFormat('vi-VN',{minimumFractionDigits:2,maximumFractionDigits:2}).format(Number(value)||0)+'đ';
 const printFee=row=>{const value=row?.printFee??row?.print_fee??0;return typeof value==='number'?value:Number(String(value).replace(/\./g,'').replace(',','.'))||0;};
 const fetchBytes=async url=>{const response=await fetch(url);if(!response.ok)throw new Error('Không tải được font PDF.');return await response.arrayBuffer()};
 const imageBytes=async image=>{if(!image)return null;const canvas=document.createElement('canvas'),ratio=Math.min(1,1000/Math.max(image.naturalWidth||image.width,1));canvas.width=Math.max(1,Math.round((image.naturalWidth||image.width)*ratio));canvas.height=Math.max(1,Math.round((image.naturalHeight||image.height)*ratio));const context=canvas.getContext('2d');context.fillStyle='#fff';context.fillRect(0,0,canvas.width,canvas.height);context.drawImage(image,0,0,canvas.width,canvas.height);return new Promise(resolve=>canvas.toBlob(async blob=>resolve(blob?await blob.arrayBuffer():null),'image/jpeg',.9))};
 const wrap=(font,value,size,width)=>{const lines=[];for(const paragraph of String(value??'').split('\n')){let line='';for(const word of paragraph.split(/\s+/).filter(Boolean)){const next=line?line+' '+word:word;if(font.widthOfTextAtSize(next,size)<=width){line=next;continue}if(line)lines.push(line);line=word;}lines.push(line);}return lines.length?lines:[''];};
 // Use the approved HRC layout for geometry, but draw into PDF vector primitives.
 // Canvas coordinates retain the original template's margins and pagination.
 // HRC: thêm dòng "Đóng gói: … /thùng; nặng … kg/thùng" dưới tên (dùng chung cho PDF và bản in canvas).
 const hrcRows=state=>state.rows.map(row=>{
  if(QuoteMath.manualLineDescription(row)!==null)return row;
  const parts=[];
  if(Number(row.perCarton)>0)parts.push(`${Number(row.perCarton).toLocaleString('vi-VN')} ${row.unit||'cái'}/thùng`);
  if(Number(row.cartonWeight)>0)parts.push(`nặng ${Number(row.cartonWeight).toLocaleString('vi-VN')} kg/thùng`);
  return {...row,name:[row.name,parts.length?`Đóng gói: ${parts.join('; ')}`:''].filter(Boolean).join('\n')};
 });
 function createHrcVector({pdf,regular,bold,state,images,banner,imageAssets,bannerAsset,layout,onField}) {
  const sourceWidth=1240, sourceHeight=1754, scale=W/sourceWidth;
  const assets=new Map(images.map((image,index)=>[image,imageAssets[index]]));
  assets.set(banner,bannerAsset);
  const color=value=>{const hex=String(value||'#000').replace('#','');const full=hex.length===3?[...hex].map(c=>c+c).join(''):hex;return PDFLib.rgb(...[0,2,4].map(i=>parseInt(full.slice(i,i+2),16)/255));};
  function createCanvas() {
   const page=pdf.addPage([W,H]);let tx=0,ty=0;
   const context={
    font:'20px "Times New Roman"',fillStyle:'#000',strokeStyle:'#000',lineWidth:1,textAlign:'left',textBaseline:'alphabetic',
    translate(x,y){tx+=x;ty+=y;},
    measureText(value){const size=Number(this.font.match(/([\d.]+)px/)[1]);return {width:(this.font.includes('bold')?bold:regular).widthOfTextAtSize(String(value),size)};},
    fillRect(x,y,width,height){page.drawRectangle({x:(tx+x)*scale,y:H-(ty+y+height)*scale,width:width*scale,height:height*scale,color:color(this.fillStyle)});},
    strokeRect(x,y,width,height){page.drawRectangle({x:(tx+x)*scale,y:H-(ty+y+height)*scale,width:width*scale,height:height*scale,borderColor:color(this.strokeStyle),borderWidth:this.lineWidth*scale});},
    fillText(value,x,y){
     const text=String(value),size=Number(this.font.match(/([\d.]+)px/)[1]),font=this.font.includes('bold')?bold:regular;
     const width=font.widthOfTextAtSize(text,size),offset=this.textAlign==='center'?width/2:this.textAlign==='right'?width:0;
     page.drawText(text,{x:(tx+x-offset)*scale,y:H-(ty+y)*scale,size:size*scale,font,color:color(this.fillStyle),...(this.font.includes('italic')?{ySkew:PDFLib.degrees(10)}:{})});
    },
    drawImage(image,x,y,width,height){const asset=assets.get(image);if(asset)page.drawImage(asset,{x:(tx+x)*scale,y:H-(ty+y+height)*scale,width:width*scale,height:height*scale});}
   };
   return {width:sourceWidth,height:sourceHeight,getContext:()=>context};
  }
  const rows=hrcRows(state);
  HrcPdf.createPages({layout,onField,state:{...state,rows},images,banner,createCanvas,width:sourceWidth,height:sourceHeight});
  return pdf.save();
 }
 // `preview` replaces only the output document, so the screen shows the same layout code as the file.
 async function create({state,images,banner,saleRows=null,saleColumns=[],resources,layout,preview,onField}){
  globalThis.QuoteSellerIdentity.assertPaymentOwner(state);
  const isSale=Array.isArray(saleRows);
  if(isSale&&(saleRows.length!==state.rows.length||saleColumns.length!==8))throw Error('Bảng PDF Sale không khớp dữ liệu báo giá.');
  const isB2b=isSale||state.type==='B2B'||state.type==='VIGIFTS';
  const showB2bDiscountColumn=state.type==='B2B'&&state.hideB2bDiscountColumn!==true;
  const M=isB2b?W*10/210:12;
  const topInset=isB2b?H*15/297-8:0,staffShift=isSale?W*20/210:state.type==='B2B'?W*10/210:state.type==='VIGIFTS'?W*20/210:0;
  if(!globalThis.fontkit)throw new Error('Chưa tải được bộ font cho PDF. Vui lòng tải lại trang.');
  const pdf=preview?.pdf||await PDFLib.PDFDocument.create();pdf.registerFontkit(resources?.fontkit||globalThis.fontkit);
  const regular=await pdf.embedFont(resources?.fonts?.[0]||await fetchBytes('fonts/TimesNewRoman.ttf'),{subset:true}),bold=await pdf.embedFont(resources?.fonts?.[1]||await fetchBytes('fonts/TimesNewRomanBold.ttf'),{subset:true});
  const encodedAssets=new Map();
  const embed=preview?.embed||(async image=>{if(image?.dataUrl){if(!encodedAssets.has(image.dataUrl))encodedAssets.set(image.dataUrl,image.dataUrl.startsWith('data:image/png')?pdf.embedPng(image.dataUrl):pdf.embedJpg(image.dataUrl));return encodedAssets.get(image.dataUrl);}const bytes=await imageBytes(image);return bytes?pdf.embedJpg(bytes):null;});
  const imageAssets=await Promise.all(images.map(embed)),bannerAsset=await embed(banner);
  if(state.type==='HRC'&&!isSale)return createHrcVector({pdf,regular,bold,state,images,banner,imageAssets,bannerAsset,layout,onField});
  const isVigifts=isSale||state.type==='VIGIFTS';
  // Vigifts keeps its own compact table so discount is visible beside the price.
  const columns=isSale?[20,68,158,30,86,66,55,88]:isVigifts?[22,58,130,27,22,45,27,36,36,45]:isB2b?(showB2bDiscountColumn?[18,122,24,22,62,39,26,34,43,45]:[22,142,30,30,78,48,37,50,51]):[20,60,140,35,40,63,70,68];
  const scale=(W-M*2)/columns.reduce((sum,width)=>sum+width,0),widths=columns.map(width=>width*scale);
  let page,y,pageIndex=-1;
  const styleOf=(name,base)=>({align:'left',scale:100,...base,...layout?.styles?.[name]});
  const mark=(name,x,top,width,height,size)=>onField?.({name,page:pageIndex,x:x/W,y:top/H,w:width/W,h:height/H,size:size/H});
  const alignX=(align,width)=>align==='right'?W-M-width:align==='center'?(W-width)/2:M;
  const rect=(x,top,width,height,fill=PDFLib.rgb(1,1,1))=>page.drawRectangle({x,y:H-top-height,width,height,color:fill,borderColor:line,borderWidth:.45});
  const write=(value,x,top,options={})=>page.drawText(String(value??''),{x,y:H-top-(options.size||8),font:options.bold?bold:regular,size:options.size||8,color:options.color||PDFLib.rgb(0,0,0),...(options.italic?{ySkew:PDFLib.degrees(10)}:{})});
  const cell=(value,x,top,width,height,options={})=>{rect(x,top,width,height,options.fill);const size=options.size||7.2,lines=wrap(options.bold?bold:regular,value,size,width-7),lh=size+2,block=lines.length*lh,start=top+(height-block)/2+1;lines.forEach((text,index)=>{const textWidth=(options.bold?bold:regular).widthOfTextAtSize(text,size);const left=options.align==='right'?x+width-4-textWidth:options.align==='left'?x+4:x+(width-textWidth)/2;write(text,left,start+index*lh,{size,bold:options.bold});});};
  const drawImage=(asset,x,top,width,height)=>{if(!asset)return;const ratio=Math.min(width/asset.width,height/asset.height),w=asset.width*ratio,h=asset.height*ratio;page.drawImage(asset,{x:x+(width-w)/2,y:H-top-height+(height-h)/2,width:w,height:h});};
  const title=continued=>{page=pdf.addPage([W,H]);pageIndex++;y=12;if(continued&&isB2b)return;if(bannerAsset)drawImage(bannerAsset,M,8+topInset,W-M*2,57);
  // Ảnh tiêu đề đã có tên công ty; chỉ in dòng tên · MST khi không có ảnh.
  if(!bannerAsset){
    const seller=globalThis.QuoteSellerIdentity.sellerFor(state.type),identity=seller.name+' · MST '+seller.tax;
    write(identity,(W-regular.widthOfTextAtSize(identity,8))/2,8+topInset,{size:8,color:blue});
  }
  const titleTop=(bannerAsset?79:20)+topInset;if(layout){
    const style=styleOf('title',{bold:true,align:'center'}),face=style.bold?bold:regular,wanted=14*style.scale/100;
    const size=Math.min(wanted,wanted*(W-2*M)/face.widthOfTextAtSize(layout.title,wanted));
    const color=layout.color?PDFLib.rgb(...[1,3,5].map(i=>parseInt(layout.color.slice(i,i+2),16)/255)):blue;
    // Same baseline at every size, clear of the date line below.
    write(layout.title,alignX(style.align,face.widthOfTextAtSize(layout.title,size)),titleTop+Math.min(0,14-wanted),{size,bold:style.bold,italic:style.italic,color});
  }else write(isVigifts?'BẢNG CHÀO GIÁ':isB2b?'BẢNG CHÀO GIÁ':'BẢNG BÁO GIÁ',W/2-(isB2b?48:45),titleTop,{size:14,bold:true,color:blue});if(!continued)mark('title',M,titleTop-1,W-2*M,18,14);write(`Ngày ${(state.date||'').split('-').reverse().join('/')}`,W/2-35,titleTop+19,{size:8});if(continued){write('Tiếp theo',M,titleTop+36,{size:8,italic:true});y=titleTop+48;return;}const customer=[`Số BG: ${state.quoteNo||''}`,`Tên khách hàng: ${state.customer||''}`,`Người liên hệ: ${state.contact||''}${state.phone?' · '+state.phone:''}`];const staff=[`Phụ trách: ${state.owner||''}`,`SĐT: ${state.ownerPhone||''}`];customer.forEach((text,index)=>write(text,M,titleTop+38+index*12,{size:7.4,bold:true}));staff.forEach((text,index)=>{const w=bold.widthOfTextAtSize(text,7.4);write(text,W-M-staffShift-w,titleTop+38+index*12,{size:7.4,bold:true});});write(`Kính gửi: ${state.customer||'Quý khách hàng'};`,M,titleTop+79,{size:8.5,bold:true});if(layout){
    y=titleTop+94;
    for(const name of ['intro','lead']){
      if(!layout[name])continue;
      const style=styleOf(name),face=style.bold?bold:regular,size=7.5*style.scale/100,start=y;
      for(const text of wrap(face,layout[name],size,W-2*M)){write(text,alignX(style.align,face.widthOfTextAtSize(text,size)),y,{size,bold:style.bold,italic:style.italic});y+=13*style.scale/100;}
      mark(name,M,start-2,W-2*M,y-start,size);
    }
    y+=1;return;
  }
  write('Rất cảm ơn sự quan tâm của Quý khách đến sản phẩm của Công ty chúng tôi.',M,titleTop+94,{size:7.5});write('Theo yêu cầu của Quý khách, chúng tôi xin gửi bảng chào giá các sản phẩm theo chi tiết như sau:',M,titleTop+107,{size:7.5});mark('intro',M,titleTop+92,W-2*M,13,7.5);mark('lead',M,titleTop+105,W-2*M,13,7.5);y=titleTop+121;};
  const tableHeader=()=>{let x=M;const labels=isSale?saleColumns:isVigifts?['STT','HÌNH ẢNH','TÊN HÀNG','ĐVT','SL','ĐƠN GIÁ','CK','PHÍ IN','GIÁ SAU CK','THÀNH TIỀN']:isB2b?(showB2bDiscountColumn?['STT','TÊN HÀNG','ĐVT','SL','HÌNH ẢNH','ĐƠN GIÁ','CK','PHÍ IN','GIÁ SAU CK','THÀNH TIỀN']:['STT','TÊN HÀNG','ĐVT','SL','HÌNH ẢNH','ĐƠN GIÁ','PHÍ IN','GIÁ SAU GIẢM','THÀNH TIỀN']):['STT','MÃ HÀNG','TÊN HÀNG','ĐVT','SL','ĐƠN GIÁ','THÀNH TIỀN','HÌNH ẢNH'];labels.forEach((label,index)=>{cell(label,x,y,widths[index],isSale?36:27,{fill:header,size:6.5,bold:true});x+=widths[index];});y+=isSale?36:27;};
  const b2bDescription=row=>[row.name,`- Thương hiệu: ${row.brand||'Gốm sứ Minh Long I'}`,`- Mã hàng: ${row.sku}`,row.bundleContents?`- Bộ gồm: ${row.bundleContents}`:'',`- In ấn logo: ${row.printFee>0?(row.printDescription||'Có tính phí in ấn logo'):'Chưa bao gồm chi phí in ấn logo'}`,`- Đóng gói: ${row.packagingDescription||'theo tiêu chuẩn nhà sản xuất'}`].filter(Boolean).join('\n');
  const hrcDescription=row=>{const number=value=>new Intl.NumberFormat('vi-VN',{maximumFractionDigits:3}).format(Number(value));const parts=[];if(Number(row.perCarton)>0)parts.push(`${number(row.perCarton)} ${row.unit||'cái'}/thùng`);if(Number(row.cartonWeight)>0)parts.push(`nặng ${number(row.cartonWeight)} kg/thùng`);return [row.name,parts.length?`Đóng gói: ${parts.join('; ')}`:''].filter(Boolean).join('\n');};
  // Sale changes only the product table; the legal entity follows the quote type.
  function saleRow(row,index){
   const size=7.2,lh=9.2,format=n=>n==null?'—':Number(n).toLocaleString('vi-VN',{maximumFractionDigits:6});
   const values=[row.index,'',row.name,row.quantity,row.average,row.unitPrice,row.printFee,row.amount];
   const content=values.map((v,i)=>{
    const source=i<3?String(v):i===3?format(v):v==null?'—':unitNumber(v),lines=[];
    for(const paragraph of source.split(/\r?\n/)){let current='';
    for(const char of paragraph.replace(/\s+/g,' ').trim()){
     if(regular.widthOfTextAtSize(current+char,size)>widths[i]-8&&current){const at=current.lastIndexOf(' ');if(at>current.length/2){lines.push(current.slice(0,at));current=current.slice(at+1);}else{lines.push(current);current='';}}current+=char;
    }lines.push(current);}
    return lines;
   });
   const count=Math.max(...content.map(lines=>lines.length));let offset=0;
   while(offset<count){
    if(y+64>H-M){title(true);tableHeader();}
    const take=Math.min(count-offset,Math.max(1,Math.floor((H-M-y-8)/lh))),height=Math.max(60,take*lh+8);let x=M;
    content.forEach((lines,i)=>{cell(lines.slice(offset,offset+take).join('\n'),x,y,widths[i],height,{size,bold:i===7,align:i>=3?'right':i===2?'left':'center'});if(i===1&&offset===0)drawImage(imageAssets[index],x+3,y+3,widths[i]-6,height-6);x+=widths[i];});
    y+=height;offset+=take;if(offset<count){title(true);tableHeader();}
   }
  }
  title(false);tableHeader();
  for(let index=0;index<state.rows.length;index++){
   if(isSale){saleRow(saleRows[index],index);continue;}
   const row=state.rows[index],fee=printFee(row),pdfRow={...row,printFee:fee},after=QuoteMath.after(pdfRow,state),description=QuoteMath.manualLineDescription(row)??(isVigifts?[row.name,`- Thương hiệu: ${row.brand||'Chưa ghi'}`,`- In ấn logo: ${fee>0?(row.printDescription||'Có tính phí in ấn logo'):'Chưa bao gồm chi phí in ấn logo'}`,`- Mã hàng: ${row.sku}`,`- Đóng gói: ${row.packagingDescription||'theo tiêu chuẩn nhà sản xuất'}`].join('\n'):isB2b?b2bDescription(pdfRow):hrcDescription(row));const discount=row.discountType==='amount'?`${unitNumber(row.discount)}`:`${number(row.discount)}%`;const values=isVigifts?[index+1,'',description,row.unit||'',row.qty,unitNumber(row.price),discount,fee>0?unitNumber(fee):'',unitNumber(after),unitNumber(QuoteMath.lineAmount(pdfRow,state))]:isB2b?(showB2bDiscountColumn?[index+1,description,row.unit||'',row.qty,'',unitNumber(row.price),discount,fee>0?unitNumber(fee):'',unitNumber(after),unitNumber(QuoteMath.lineAmount(pdfRow,state))]:[index+1,description,row.unit||'',row.qty,'',unitNumber(row.price),fee>0?unitNumber(fee):'',unitNumber(after),unitNumber(QuoteMath.lineAmount(pdfRow,state))]):[index+1,row.sku,description,row.unit||'',row.qty,unitNumber(row.price),unitNumber(QuoteMath.lineAmount(pdfRow,state)),''];const descriptionColumn=isVigifts?2:isB2b?1:2;const descriptionLines=wrap(regular,values[descriptionColumn],isVigifts?6.8:7,widths[descriptionColumn]-7).length;const contentHeight=isVigifts?Math.max(...values.map((value,column)=>wrap(column===values.length-1?bold:regular,value,6.8,widths[column]-7).length*8.8+8)):0;const asset=imageAssets[index],imageHeight=isVigifts&&asset?Math.min(64,(widths[1]-4)*asset.height/asset.width)+4:0;const rowHeight=isVigifts?Math.max(contentHeight,imageHeight):isB2b?Math.max(62,descriptionLines*8.8+10):Math.max(66,descriptionLines*9+12);const tableBottom=isB2b?H-M:H-135;if(y+rowHeight>tableBottom){title(true);tableHeader();}let x=M;values.forEach((value,column)=>{const numeric=isB2b?column>=5:column>=5&&column<=6;cell(value,x,y,widths[column],rowHeight,{size:isB2b?6.8:7.2,bold:isB2b?column===values.length-1:numeric,align:numeric?'right':column===descriptionColumn?'left':'center'});if(column===(isVigifts?1:isB2b?4:7))drawImage(imageAssets[index],x+2,y+2,widths[column]-4,rowHeight-4);x+=widths[column];});y+=rowHeight;
  }
  // Keep the approved raw calculation even when a Sale unit price has sub-cent precision.
  if (isSale && saleRows.some(r=>[r.unitPrice,r.printFee].some(n=>Math.abs(n*100-Math.round(n*100))>1e-7))) {
   if(y+16>H-80)title(true);
   write('Đơn giá và phí in hiển thị 2 số thập phân. Thành tiền tính theo giá gốc sau chiết khấu và phí in trước khi làm tròn.',M,y+3,{size:8});
   y+=16;
  }
  const totals=QuoteMath.totals(state),lastWidth=widths[widths.length-1],labelWidth=widths.slice(0,-1).reduce((sum,width)=>sum+width,0),totalRowHeight=isB2b?15:24;if(y+totalRowHeight*3+10>H-80){title(true);}for(const [label,value] of [['Tổng thành tiền',totals.subtotal],[totals.label,totals.tax],['Tổng thanh toán',totals.total]]){cell(label,M,y,labelWidth,totalRowHeight,{size:8,bold:true,align:'right'});cell(number(value),M+labelWidth,y,lastWidth,totalRowHeight,{size:8,bold:true,align:'right'});y+=totalRowHeight;}y+=10;const amountWords=globalThis.HrcPdf.amountInWords(totals.total),noteWidth=W-M*2,noteSize=9.8,noteLineHeight=13;for(const text of wrap(isSale?bold:regular,'Số tiền bằng chữ: '+amountWords+'.',9,noteWidth)){write(text,M,y,{size:9,bold:true});y+=12;}y+=7;const vigNotes=true,keyNote=/^(giá trên chỉ có hiệu lực|thanh toán|tạm ứng|số tài khoản)/i;for(const note of String(state.notes||'').split('\n').filter(Boolean)){if(vigNotes){const important=keyNote.test(note.replace(/^\s*[-•]\s*/,'')),font=important?bold:regular,body=note.replace(/^\s*[-•]\s*/,'');for(const [index,text] of wrap(font,body,noteSize,noteWidth-12).entries()){if(y+14>H-45){title(true);}if(index===0)write('•',M,y,{size:noteSize});write(text,M+12,y,{size:noteSize,bold:important});y+=14;}y+=5;continue;}const noteBold=/hiệu lực|thời gian giao hàng|địa chỉ giao hàng|thanh toán|tạm ứng|số tài khoản/i;for(const text of wrap(noteBold.test(note)?bold:regular,note,noteSize,noteWidth)){if(y+noteLineHeight>H-45){title(true);}write(text,M,y,{size:noteSize,bold:noteBold.test(text)});y+=noteLineHeight;}}const signerTop=Math.min(y+32,H-(isVigifts?H*10/297+8:26));if(layout){
    const style=styleOf('signer',{bold:true}),face=style.bold?bold:regular,size=8*style.scale/100;
    write(layout.signer,W-M-face.widthOfTextAtSize(layout.signer,size),signerTop,{size,bold:style.bold,italic:style.italic});
    mark('signer',W-M-190,signerTop-2,190,14,size);
  }else{write('Phụ trách kinh doanh',W-145,signerTop,{size:8,bold:true});mark('signer',W-M-190,signerTop-2,190,14,8);}return await pdf.save();
 }
 return {create,hrcRows};
})();
