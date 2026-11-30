import mongoose from 'mongoose';
const uri = process.env.MONGODB_URI;
if (uri !== 'mongodb://127.0.0.1:27028/tvk_ott_local') throw new Error('This fixture is restricted to the local demo database.');
const batch = 'tvk-ui-demo-v1';
const names = ['English','Telugu','Tamil','Hindi','Malayalam'];
const codes = ['en','te','ta','hi','ml'];
const films = ['beast','master','sarkar','thuppakki','mersal','bigil','ghilli'];
await mongoose.connect(uri, { serverSelectionTimeoutMS: 5000 });
const db = mongoose.connection.db;
async function insert(collection, key, fields) {
  return db.collection(collection).findOneAndUpdate(key, {$setOnInsert: {...fields, seedBatch: batch, createdAt: new Date(), updatedAt: new Date()}}, {upsert:true, returnDocument:'after'});
}
try {
  for(const [i,name] of names.entries()) await insert('languages',{code:codes[i]},{code:codes[i],englishName:name,nativeName:name,isActive:true,order:i});
  for(const [i,name] of ['Drama','Romance','Thriller','Comedy','Horror','Action'].entries()) await insert('genres',{slug:name.toLowerCase()},{name,slug:name.toLowerCase(),description:'Explore '+name+' stories',isActive:true,displayOrder:i});
  for(const [i,name] of films.entries()) {
    const isSeries = name === 'master' || name === 'thuppakki';
    const poster = '/demo/mobile/poster_'+name+'.png';
    const movie = await insert('contents',{slug:'tvk-demo-'+name},{title:name.toUpperCase(),description:'Demo content for the original TVK UI. Sample footage only.',type:isSeries?'series':'movie',language:names,languages:names,genres:['Drama','Action'],releaseYear:2026,ageRating:'U',thumbnailUrl:poster,posterUrl:poster,bannerUrl:'/demo/mobile/hero_vijay.png',isActive:true,isDeleted:false,isTrending:true,isBlockbuster:!isSeries,isFeatured:true,trendingRank:i+1,trendingPriority:i,blockbusterPriority:i,pricing:'free',tags:['demo',batch],cast:[]});
    if(movie.seedBatch !== batch) continue;
    await insert('banners',{seedBatch:batch,linkedContentId:movie._id},{title:movie.title,subtitle:'Demo preview',imageUrl:'/demo/mobile/hero_vijay.png',linkedContentId:movie._id,linkedContentType:movie.type,isActive:true,isDeleted:false,order:i});
    if(isSeries) {
      const season = await insert('seasons',{seedBatch:batch,seriesId:movie._id,seasonNumber:1},{seriesId:movie._id,seasonNumber:1,title:'Season 1',isActive:true,isDeleted:false,language:names});
      for(let episodeNumber=1;episodeNumber<=3;episodeNumber++) await insert('episodes',{seedBatch:batch,seriesId:movie._id,seasonId:season._id,episodeNumber},{seriesId:movie._id,seasonId:season._id,season:1,episodeNumber,title:'Demo Episode '+episodeNumber,description:'Sample footage for UI testing.',isActive:true,isDeleted:false,status:'Published',isFree:true,duration:13,thumbnailUrl:poster,languages:names.map(language=>({language,videoFiles:[{quality:'720p',videoUrl:'https://flutter.github.io/assets-for-api-docs/assets/videos/bee.mp4',duration:13}]}))});
    }
  }
  for(const collection of ['contents','banners','seasons','episodes']) console.log(collection+': '+await db.collection(collection).countDocuments({seedBatch:batch})+' demo records');
} finally { await mongoose.disconnect(); }
