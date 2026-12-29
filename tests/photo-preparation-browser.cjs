// Real, offline Chrome codec + prepared attachment storage seam.
const {readFileSync} = require('node:fs');
const {createServer} = require('node:http');
const {join} = require('node:path');
const {chromium} = require(process.env.PLAYWRIGHT_MODULE || 'playwright');
const modules = new Set(['photo-preparation.mjs','save.mjs','workout.mjs','template.mjs','exercise.mjs']);
const server = createServer((req,res) => {
  const name = req.url.slice(1);
  if (!name) return res.writeHead(200,{'Content-Type':'text/html'}).end('<title>Offline photo preparation</title>');
  if (!modules.has(name)) return res.writeHead(404).end();
  try {res.writeHead(200,{'Content-Type':'text/javascript'}).end(readFileSync(join(__dirname,'..',name)));}
  catch {res.destroy();}
});
(async () => {
  await new Promise(resolve => server.listen(0,'127.0.0.1',resolve));
  let browser;
  try {
    browser = await chromium.launch({channel:'chrome'});
    const context = await browser.newContext({serviceWorkers:'block'});
    const page = await context.newPage();
    await page.goto(`http://127.0.0.1:${server.address().port}/`);
    await page.evaluate(async () => {
      window.photo = await import('./photo-preparation.mjs');
      window.storage = await import('./save.mjs');
    });
    await context.setOffline(true);
    await context.route('**/*',route => route.abort());
    await page.evaluate(async () => {
      const {prepareSetupPhoto,PhotoPreparationError,PHOTO_LIMITS} = window.photo;
      const check = (value,message) => {if (!value) throw new Error(message);};
      const reject = async (job,code) => {
        try {await job;} catch (error) {
          check(error instanceof PhotoPreparationError && error.code === code,`Expected ${code}, received ${error.code}: ${error}`);
          return;
        }
        throw new Error(`Expected ${code} rejection`);
      };
      check(await fetch('/uncached').then(()=>false,()=>true),'Network not blocked');
      const canvas = document.createElement('canvas');
      const paint = canvas.getContext('2d');
      const fixture = (width,height,type) => {
        canvas.width = width; canvas.height = height;
        paint.fillStyle = '#ef0000'; paint.fillRect(0,0,width/2,height);
        paint.fillStyle = '#0000ef'; paint.fillRect(width/2,0,width/2,height);
        return new Promise(resolve=>canvas.toBlob(resolve,type,0.93));
      };
      const png = await fixture(2000,1000,'image/png');
      const staged = await prepareSetupPhoto(new File([png],'private-name.jpg',{type:'image/gif'}));
      check(Object.isFrozen(staged) && staged.kind === 'photo' && staged.blob.type === 'image/jpeg','Not an immutable JPEG attachment');
      check(staged.width === 1600 && staged.height === 800 && staged.blob.size <= PHOTO_LIMITS.outputBytes,'PNG not downsized');
      check(!('poster' in staged) && !(staged.blob instanceof File),'Stored a redundant poster or source file');
      const store = await window.storage.openWorkoutStore();
      const saved = await store.createExercise('offline-photo',{name:'Offline photo',category:'Push'},[staged]);
      const asset = await store.readMediaAsset(staged.key);
      check(saved.status === 'saved' && asset.blob.size === staged.blob.size,'Offline storage did not accept prepared bytes');
      const decoded = await createImageBitmap(asset.blob);
      try {check(decoded.width === 1600 && decoded.height === 800,'Stored JPEG did not decode');} finally {decoded.close();}
    });
    console.log(`Offline photo preparation + storage passed (Chrome ${browser.version()})`);
  } finally {
    await browser?.close();
    await new Promise(resolve=>server.close(resolve));
  }
})().catch(error=>{console.error(error); process.exitCode=1;});
