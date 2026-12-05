import { chromium } from 'playwright';
import AxeBuilder from '@axe-core/playwright';
import { mkdir, writeFile } from 'node:fs/promises';
import assert from 'node:assert/strict';
const out=process.env.QA_OUTPUT||'qa-evidence'; await mkdir(out,{recursive:true});
const browser=await chromium.launch();
const results=[];
const sites=[['product',process.env.PRODUCT_URL||'http://127.0.0.1:8765/'],['portfolio','https://alirezabelal.ir/work/lab/cafebazaar-crawler/']];
try {
for(const [name,url] of sites) for(const width of [320,375,390,768,1024,1440,1920]){
 const context=await browser.newContext({viewport:{width,height:900},reducedMotion:'reduce'});
 const page=await context.newPage();
 const errors=[],requests=[],bad=[];
 page.on('pageerror',e=>errors.push(e.message));
 page.on('console',m=>{if(m.type()==='error')errors.push(m.text());});
 page.on('request',r=>requests.push(r.url()));
 page.on('response',r=>{if(r.status()>=400)bad.push([r.status(),r.url()]);});
 await page.goto(url,{waitUntil:'networkidle'}); await page.evaluate(()=>document.fonts.ready);
 if(name==='portfolio') await page.waitForTimeout(3800); // Cover the shared layout's deferred analytics window.
 assert.equal(await page.locator('h1').count(),1);
 assert(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1),'horizontal overflow '+name+' '+width);
 assert(await page.locator('img').evaluateAll(xs=>xs.every(x=>x.complete&&x.naturalWidth>0)),'broken image');
 for(const a of await page.locator('a[href^="#"]').all()){const href=await a.getAttribute('href');if(href!=='#')assert(await page.locator(href).count(),'missing anchor '+href);}
 if(name==='product'){
  assert(await page.locator('a[href="https://github.com/AlirezaBelal/cafebazaar-crawler"]').count(),'Source CTA destination');
 }else{
  const canonical='https://alirezabelal.ir/cafebazaar-crawler/';
  const historical='https://alirezabelal.github.io/cafebazaar-crawler/';
  const cta=page.locator('a[href="'+canonical+'"], a[href="'+historical+'"]').first();
  assert(await cta.count(),'Product CTA destination');
  if(width===320){
   const landing=await page.request.get(await cta.getAttribute('href'));
   assert.equal(landing.status(),200);
   assert.equal(landing.url(),canonical,'Product CTA reaches the verified custom domain');
   const redirect=await page.request.get(historical,{maxRedirects:0});
   assert.equal(redirect.status(),301,'Historical URL permanently redirects');
   assert.equal(redirect.headers().location,canonical,'Historical URL preserves the project path');
  }
 }
 await page.screenshot({path:out+'/'+name+'-'+width+'.png',fullPage:true});
 await page.keyboard.press('Tab');
 assert(await page.evaluate(()=>{const e=document.activeElement;const c=getComputedStyle(e);return e!==document.body&&(c.outlineStyle!=='none'||c.boxShadow!=='none');}),'visible keyboard focus');
 for(const summary of await page.locator('summary').all()){await summary.focus();await page.keyboard.press('Enter');}
 if(name==='product'){await page.locator('nav a[href="#workflow"]').first().click();assert.equal(new URL(page.url()).hash,'#workflow');assert.equal(await page.evaluate(()=>getComputedStyle(document.documentElement).scrollBehavior),'auto');}
 for(const pre of await page.locator('pre').all()){if(await pre.isVisible() && await pre.evaluate(e=>e.scrollWidth>e.clientWidth+1)){await pre.scrollIntoViewIfNeeded();await pre.focus();assert(await pre.evaluate(e=>e===document.activeElement),'code receives keyboard focus');const before=await pre.evaluate(e=>e.scrollLeft);await page.keyboard.down('ArrowRight');await page.waitForTimeout(350);await page.keyboard.up('ArrowRight');await page.waitForTimeout(200);const after=await pre.evaluate(e=>e.scrollLeft);console.log(JSON.stringify({name,width,codeScroll:{before,after}}));assert(after>before,'keyboard code scrolling');}}
 const accessibility=await new AxeBuilder({page}).withTags(['wcag2a','wcag2aa','wcag21aa']).analyze();
 await writeFile(out+'/'+name+'-'+width+'-accessibility.json',JSON.stringify(accessibility,null,2));
 assert.deepEqual(accessibility.violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})),[],'accessibility violations');
 if(name==='product') assert(await page.locator('.blueprint img').evaluate(e=>Math.abs(e.clientWidth/e.clientHeight-e.naturalWidth/e.naturalHeight)<.02),'illustration aspect ratio');
 if(name==='product') assert(await page.locator('h1').evaluate(e=>parseFloat(getComputedStyle(e).fontSize)<=60),'compact hero scale');
 const external=requests.filter(request=>{
  const target=new URL(request);
  if(!['http:','https:'].includes(target.protocol)||target.origin===new URL(url).origin)return false;
  const portfolioAnalytics=name==='portfolio'&&target.protocol==='https:'&&(
   target.hostname==='www.googletagmanager.com'&&target.pathname==='/gtag/js'||
   /(^|\.)google-analytics\.com$/.test(target.hostname)&&target.pathname==='/g/collect'
  );
  return !portfolioAnalytics;
 });
 assert.equal(external.length,0,'unexpected external request '+external.join(','));
 assert.deepEqual(errors,[]);assert.deepEqual(bad,[]);
 if(width===375||width===1440) await page.screenshot({path:out+'/'+name+'-'+width+'-keyboard.png',fullPage:true});
 results.push({name,width,url,errors,external,assets:'passed',overflow:'passed',keyboard:'passed',h1:await page.locator('h1').evaluate(e=>getComputedStyle(e).fontSize)});
 await context.close();
}
} finally {await writeFile(out+'/results.json',JSON.stringify(results,null,2));await browser.close();}
