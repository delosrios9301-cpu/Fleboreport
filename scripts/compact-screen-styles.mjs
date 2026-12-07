import { createHash } from 'node:crypto';
// Solo agrupa enlaces consecutivos, locales, con el mismo media y en la
// raíz. No atraviesa un script o style ni cambia el orden de precedencia.
const start=/<link rel="stylesheet" href="\.\/([\w.-]+\.css(?:\?[^"\s]*)?)" media="screen">/g;
export async function compactScreenStyles(html,readCss,minifyCss){
 const matches=[...html.matchAll(start)],groups=[],used=new Set(),bundles=[];
 for(const hit of matches){
  const current=groups.at(-1),last=current?.at(-1);
  if(last&&/^\s*$/.test(html.slice(last.index+last[0].length,hit.index)))current.push(hit);
  else groups.push([hit]);
 }
 for(const group of groups.reverse()){
  if(group.length<3)continue;
  const pieces=await Promise.all(group.map(x=>readCss(x[1].split('?')[0])));
  if(pieces.some(x=>/^[\s\S]*?@(?:import|charset|namespace)\b/i.test(x)))continue;
  // Minificar cada hoja por separado y después concatenar: conserva orden,
  // media, capas, propiedades personalizadas y el significado de url().
  const css=(await Promise.all(pieces.map(minifyCss))).join('\n');
  const file='screen-'+createHash('sha256').update(css).digest('hex').slice(0,12)+'.css';
  const end=group.at(-1).index+group.at(-1)[0].length;
  html=html.slice(0,group[0].index)+'<link rel="stylesheet" href="./'+file+'" media="screen">'+html.slice(end);
  for(const hit of group)used.add(hit[1]);
  bundles.push({file,css});
 }
 return {html,bundles,used};
}
