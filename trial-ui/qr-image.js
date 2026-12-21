export function qrImage(writer,value){
 // ZXing EncodeHintType: ERROR_CORRECTION=0, CHARACTER_SET=1, MARGIN=5.
 const svg=writer.write(value,240,240,new Map([[0,'M'],[1,'UTF-8'],[5,4]]));svg.setAttribute('xmlns','http://www.w3.org/2000/svg');
 const bg=document.createElementNS('http://www.w3.org/2000/svg','rect');bg.setAttribute('width','100%');bg.setAttribute('height','100%');bg.setAttribute('fill','#fff');svg.prepend(bg);
 return 'data:image/svg+xml;charset=utf-8,'+encodeURIComponent(svg.outerHTML);
}
