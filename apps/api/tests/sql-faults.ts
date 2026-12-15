import pg from 'pg';
const restorers=new Set<()=>void>();
/** Simulate one driver failure without replacing database business logic. Works with pg callback and Promise queries. */
export function failSqlOnce(match:(sql:string)=>boolean,error:Error){
 const original=pg.Client.prototype.query;let calls=0;
 function restore(){pg.Client.prototype.query=original;restorers.delete(restore);}
 pg.Client.prototype.query=function(this:pg.Client,...args:unknown[]){
  const text=typeof args[0]==='string'?args[0]:(args[0] as {text?:string}|undefined)?.text??'';
  if(match(text)&&++calls===1){const callback=args.at(-1);if(typeof callback==='function'){queueMicrotask(()=>callback(error));return;}return Promise.reject(error);}
  return Reflect.apply(original,this,args);
 } as typeof original;
 restorers.add(restore);return {restore,get calls(){return calls;}};
}
export function restoreSqlFaults(){for(const restore of [...restorers].reverse())restore();}
