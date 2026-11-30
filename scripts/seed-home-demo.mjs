import mongoose from 'mongoose';
if (process.env.SEED_HOME_DEMO !== 'yes') throw new Error('Explicit demo seed switch required');
const batch='tvk-home-demo-v2';
await mongoose.connect(process.env.MONGODB_URI,{serverSelectionTimeoutMS:10000});
const db=mongoose.connection.db;
const languages=(await db.collection('languages').find({isActive:true}).toArray()).map(x=>x.englishName);
const origin='http://10.152.190.10:3000';
const names=['beast','master','sarkar','thuppakki','mersal','bigil','ghilli'];
const video='https://flutter.github.io/assets-for-api-docs/assets/videos/bee.mp4';
async function insert(collection,key,data){return db.collection(collection).findOneAndUpdate({...key,seedBatch:batch},{$setOnInsert:{...data,seedBatch:batch,createdAt:new Date(),updatedAt:new Date()}},{upsert:true,returnDocument:'after'});}
try {
for(let i=0;i<names.length;i++){
 const name=names[i],series=[1,3,5].includes(i),poster=origin+'/demo/mobile/poster_'+name+'.png';
 const item=await insert('contents',{slug:'home-demo-'+name},{title:'[DEMO] '+name.toUpperCase(),slug:'home-demo-'+name,description:'Demo catalogue preview. Plays sample footage.',type:series?'series':'movie',language:languages,languages,genres:['Drama','Action'],releaseYear:2026,ageRating:'U',thumbnailUrl:poster,posterUrl:poster,bannerUrl:poster,videoUrl:video,duration:13,isActive:true,isDeleted:false,isTrending:true,isBlockbuster:!series,isFeatured:true,trendingRank:i+1,pricing:'free',tags:['demo',batch],cast:[]});
 if(i<5) await insert('banners',{linkedContentId:item._id},{title:item.title,subtitle:'Demo catalogue preview',imageUrl:i===0?origin+'/demo/mobile/hero_greatest.png':poster,linkedContentId:item._id,linkedContentType:item.type,isActive:true,isDeleted:false,order:20-i});
 if(series){const season=await insert('seasons',{seriesId:item._id,seasonNumber:1},{seriesId:item._id,seasonNumber:1,title:'Season 1',isActive:true,isDeleted:false,language:languages});
 for(let n=1;n<=3;n++)await insert('episodes',{seriesId:item._id,seasonId:season._id,episodeNumber:n},{seriesId:item._id,seasonId:season._id,season:1,episodeNumber:n,title:'Demo Episode '+n,description:'Sample footage',isActive:true,isDeleted:false,status:'Published',isFree:true,duration:13,thumbnailUrl:poster,languages:languages.map(language=>({language,title:'Demo Episode '+n,videoFiles:[{quality:'720p',videoUrl:video,duration:13}]}))});
}}
for(const name of ['contents','banners','seasons','episodes'])console.log(name+': '+await db.collection(name).countDocuments({seedBatch:batch}));
}finally{await mongoose.disconnect()}
