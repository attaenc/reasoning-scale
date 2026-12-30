'use strict';
const {chromium} = require('./test-runtime.cjs')('playwright');
const path = require('node:path');
const url = require('node:url');
const root=path.join(__dirname,'..');
(async()=>{
  const browser=await chromium.launch({channel:'msedge', headless:true});
  try {
    const page = await browser.newPage();
    page.on('pageerror',e=>console.error(e));
    page.on('console',msg=>console.log(msg.text().slice(0,240)));
    await page.goto(url.pathToFileURL(path.join(root,'dist','推理刻度.html')).href);
    await page.emulateMedia({reducedMotion:'reduce'});
    for(const [width,height] of [[1440,960],[1280,768],[390,844]]) {
      await page.setViewportSize({width,height});
      await page.screenshot({path:path.join(root,'.preview-'+width+'.png'),fullPage:true});
    }
  } finally {await browser.close()}
})()
