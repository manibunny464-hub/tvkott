const {readFileSync}=require('node:fs'); const vm=require('node:vm'); const assert=require('node:assert/strict');
const source=readFileSync(require('node:path').join(__dirname,'../src/app/api/user/offline-manifest/route.js'),'utf8').replace(/^import .*;\n/gm,'').replace('export async function POST','async function POST')+'\nthis.POST=POST;';
async function run({free=true, downloadable=true, plan=null, episode=false, format='mp4', denied=false, subtitles=true}={}) {
 const body={contentId:'a'.repeat(24),episodeId:episode?'b'.repeat(24):'',language:'te',quality:'720p'};
 const variant={language:'te',videoFiles:[{quality:'720p',videoUrl:'https://media.test/video.'+format}],subtitles:[{subtitleLanguage:'en',text:'WEBVTT'}]};
 const content={type:episode?'series':'movie',isDownloadable:downloadable,pricing:free?'free':'premium'};
 let episodeFilter;
 const c={Response,URL,Date,process:{env:{}},mongoose:{isObjectIdOrHexString:s=>/^[a-f0-9]{24}$/.test(s)},requireAuth:async()=>denied?{error:new Response(null,{status:401})}:{user:{userId:'user1'}},dbConnect:async()=>{},getMasterSettings:async()=>({player:{enableSubtitles:subtitles}}),Content:{findOne:()=>({lean:async()=>content})},Episode:{findOne:f=>{episodeFilter=f;return {lean:async()=>({isFree:free,isDownloadable:downloadable,languages:[variant]})}}},Subscription:{findOne:()=>({sort:()=>({lean:async()=>plan})})},publishedMovieLanguages:async()=>[variant]};vm.createContext(c);vm.runInContext(source,c);
 return {response:await c.POST({url:'https://app.test/api/user/offline-manifest',json:async()=>body}),episodeFilter};
}
(async()=>{
 assert.equal((await run({denied:true})).response.status,401);
 assert.equal((await run({downloadable:false})).response.status,403);
 assert.equal((await run({free:false})).response.status,403);
 assert.equal((await run({format:'m3u8'})).response.status,409);
 const ok=await run({episode:true}); assert.equal(ok.response.status,200);assert.equal(ok.episodeFilter.status,'Published');assert.equal(ok.episodeFilter.seriesId,'a'.repeat(24));
 const hidden=await (await run({subtitles:false})).response.json();assert.deepEqual(hidden.download.subtitles,[]);
 const end=new Date(Date.now()+3600000);const paid=await (await run({free:false,plan:{endDate:end,featuresSnapshot:{offlineDownloads:true,videoQuality:'1080p'}}})).response.json();assert.equal(paid.download.expiresAt,end.toISOString());
 assert.equal((await run({free:false,plan:{endDate:end,featuresSnapshot:{offlineDownloads:true,videoQuality:'480p'}}})).response.status,403);
 console.log('8 offline authorization checks passed (unit handler tests; no database or media calls).');
})().catch(e=>{console.error(e);process.exitCode=1});
