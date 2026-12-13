"""Extract published per-serving nutrients and estimate uncooked serving weights."""
import json
import re
from pathlib import Path
public = Path(__file__).resolve().parents[1] / 'public'
recipes = json.loads((public / 'data/recipes.json').read_text())
nutrition = {}
for entry in recipes:
    recipe = entry['en']
    raw = (public / 'legacy/recipes' / entry['id'] / 'page.html').read_text()
    matches = dict(re.findall(r'</svg>(Calories|Protein|Carbs|Fat|Fibre)</dt><dd>([0-9.,]+)', raw))
    # Avoid inventing weights for ingredients listed in non-gram units.
    grams = [re.match(r'^(\d+(?:\.\d+)?) g ', item) for item in recipe['recipeIngredient']]
    if len(matches) == 5 and all(grams) and isinstance(recipe.get('recipeYield'), int):
        portion = round(sum(float(item[1]) for item in grams) / recipe['recipeYield'])
        if portion:
            nutrition[entry['id']] = {'portion':portion, 'perServing':{key.lower():float(value.replace(',','')) for key,value in matches.items()}}
(public / 'data/recipe-nutrition.json').write_text(json.dumps(nutrition, separators=(',',':')))
print(len(nutrition))
