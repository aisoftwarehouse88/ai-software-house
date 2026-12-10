"""Collect installed browser/package identities without installation or inference."""
import json, os, sys, hashlib
from importlib.metadata import version,PackageNotFoundError

def main():
    if sys.platform!='win32':return 42
    out={'schema':1,'playwrightVersion':'0.0.0','lxmlVersion':'0.0.0','chromiumSha256':'0'*64,'firefoxSha256':'0'*64}
    for name in ('playwright','lxml'):
        try:out[name+'Version']=version(name)
        except PackageNotFoundError:pass
    if out['playwrightVersion']!='0.0.0':
        from playwright.sync_api import sync_playwright
        with sync_playwright() as p:
            for name in ('chromium','firefox'):
                try:
                    exe=getattr(p,name).executable_path
                    if os.path.isfile(exe):
                        with open(exe,'rb') as f:out[name+'Sha256']=hashlib.file_digest(f,'sha256').hexdigest()
                except OSError:pass
    print(json.dumps(out,separators=(',',':')));return 0
if __name__=='__main__':sys.exit(main())
