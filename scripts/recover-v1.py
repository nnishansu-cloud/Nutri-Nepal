"""Recover published, anonymous NutriNepal pages and assets without changing production."""
import concurrent.futures
import json
import re
import subprocess
import xml.etree.ElementTree as ET
from pathlib import Path
from urllib.parse import urlsplit, quote

ORIGIN = 'https://nutrinepal.nutrinepal.workers.dev'
ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / 'public'


def request(path, rsc=False):
    flags = ['curl', '-fsSL', '--max-time', '35', '--retry', '2']
    if rsc:
        flags += ['-H', 'RSC: 1']
    return subprocess.check_output(flags + [ORIGIN + path])


def put(path, data):
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_bytes(data)


def page(path):
    base = path.strip('/') or '_home'
    data = request(path)
    html = data.decode('utf8')
    put(PUBLIC / 'legacy' / base / 'page.html', data)
    put(PUBLIC / 'legacy' / base / 'page.rsc', request(path + '?_rsc=nutrinepalv1', rsc=True))
    assets = set(re.findall(r'/(?:_next/static|images)/[^"<>\\\s?#\]\[]+\.(?:js|css|png|jpg|jpeg|webp|svg|woff2)(?=[?"\'\\\s<>])', html, re.I))
    recipe = next((r for text in re.findall(r'<script type="application/ld\+json">(.*?)</script>', html, re.S)
                   if (r := json.loads(text)).get('@type') == 'Recipe'), None)
    if recipe:
        for image in recipe.get('image', []):
            image = urlsplit(image)
            if image.netloc == urlsplit(ORIGIN).netloc:
                assets.add(image.path)
    return path, assets, recipe


def asset(path):
    data = request(quote(path, safe='/-._~%'))
    put(PUBLIC / path.lstrip('/'), data)
    if path.endswith('.css'):
        return set(re.findall(r'/_next/static/[^)\s"\']+\.woff2', data.decode('utf8')))
    return set()


if __name__ == '__main__':
    sitemap = ET.fromstring(request('/sitemap.xml'))
    paths = sorted({urlsplit(node.text).path for node in sitemap.iter() if node.tag.endswith('}loc')})
    with concurrent.futures.ThreadPoolExecutor(max_workers=6) as pool:
        pages = list(pool.map(page, paths))
        files = set().union(*(item[1] for item in pages))
        for path in ['/manifest.webmanifest']:
            put(PUBLIC / ('legacy-' + path[1:]), request(path))
        extra = set().union(*pool.map(asset, sorted(files)))
        list(pool.map(asset, sorted(extra - files)))
    recipes = {}
    for path, _, recipe in pages:
        if recipe and '/recipes/' in path:
            slug = path.split('/recipes/')[-1]
            recipes.setdefault(slug, {'id': slug})['ne' if path.startswith('/ne/') else 'en'] = recipe
    assert len(recipes) == 101 and all('ne' in r and 'en' in r for r in recipes.values())
    for recipe in recipes.values():
        for language in ('en', 'ne'):
            data = recipe[language]
            data['image'] = [urlsplit(url).path if urlsplit(url).netloc == urlsplit(ORIGIN).netloc else url for url in data.get('image', [])]
    (PUBLIC / 'data/recipes.json').write_text(json.dumps(list(recipes.values()), ensure_ascii=False, separators=(',', ':'))+'\n')
    (ROOT / 'src/legacy-paths.json').write_text(json.dumps(paths)+'\n')
    print(f'Recovered {len(paths)} pages, {len(recipes)} bilingual recipes and {len(files | extra)} assets.')
