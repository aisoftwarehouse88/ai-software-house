# Test authored fixture only, no live model. Render exactly via Chromium set_content.
from pathlib import Path
from subprocess import check_output
from playwright.sync_api import sync_playwright
import json
root=Path(__file__).parent
html=check_output(['node','--input-type=module','-e',"import {design,page} from './professional-fixture.mjs';import {renderProfessional} from './professional.mjs';console.log(renderProfessional(design,page));"],cwd=root,text=True).strip()
checks=[]
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',headless=True,args=['--no-sandbox']);pg=b.new_page(viewport={'width':1440,'height':1000});requests=[];errors=[];pg.on('request',lambda r:requests.append(r.url));pg.on('pageerror',lambda e:errors.append(str(e)));pg.set_content(html)
 def check(label,ok):
  assert ok,label
  checks.append(label)
 check('one main and h1',pg.locator('main').count()==1 and pg.locator('h1').count()==1)
 check('four sections and valid headings',pg.locator('main > section').count()==4 and pg.locator('#contact h2').count()==1)
 check('all internal anchor targets exist',pg.evaluate("Array.from(document.querySelectorAll('a')).every(a=>document.querySelector(a.getAttribute('href')))"))
 check('desktop no overflow',pg.evaluate('document.documentElement.scrollWidth <= innerWidth'))
 pg.screenshot(path=str(root/'professional-fixture-desktop.png'),full_page=True)
 pg.set_viewport_size({'width':390,'height':844});check('mobile no overflow',pg.evaluate('document.documentElement.scrollWidth <= innerWidth'))
 check('all visible headings',pg.locator('h1').is_visible() and pg.locator('#contact h2').is_visible())
 pg.locator('nav a[href="#contact"]').click();check('CTA navigation',pg.evaluate('location.hash')=='#contact')
 pg.screenshot(path=str(root/'professional-fixture-mobile.png'),full_page=True)
 check('no page errors or external requests',not errors and not requests)
 b.close()
print(json.dumps({'scope':'authored fixture, Chromium DOM; no live model output or visual acceptance', 'passed':len(checks),'checks':checks},indent=2))
