import re

from google.genai import types

from app.schemas import build_youtube_timestamp_url

TOKEN_PATTERN = re.compile(r"[a-z0-9\u0D80-\u0DFF]+", re.IGNORECASE)

UNIT_LABELS_SI = {
    "g": "ග්‍රෑම්",
    "kg": "කිලෝග්‍රෑම්",
    "ml": "මිලි ලීටර්",
    "l": "ලීටර්",
    "tbsp": "මේස හැඳි",
    "tsp": "තේ හැඳි",
}


def calculate_ingredient_multiplier(
    category: str,
    base_servings: int,
    target_servings: int,
) -> float:
    safe_base = max(1, base_servings)
    scale_factor = target_servings / safe_base
    if category in {"salt", "spice"} and scale_factor > 1.0:
        return 1.0 + (scale_factor - 1.0) * 0.75
    return scale_factor


def format_metric_quantity(quantity: float, unit: str) -> tuple[float, str]:
    normalized_unit = unit.strip().lower()
    if normalized_unit in {"g", "ml"}:
        if quantity >= 10:
            rounded_quantity = float(round(quantity))
            number_text = str(int(rounded_quantity))
        else:
            rounded_quantity = round(quantity, 1)
            number_text = f"{rounded_quantity:g}"
    elif normalized_unit in {"tsp", "tbsp"}:
        rounded_quantity = round(quantity * 4) / 4
        number_text = f"{rounded_quantity:g}"
    else:
        rounded_quantity = round(quantity, 2)
        number_text = f"{rounded_quantity:g}"

    unit_label = UNIT_LABELS_SI.get(normalized_unit, unit)
    return rounded_quantity, f"{unit_label} {number_text}".strip()


def scale_servings(
    ingredients: list[dict],
    base_servings: int,
    target_servings: int,
) -> dict:
    clamped_servings = max(1, min(50, int(target_servings)))
    scaled_ingredients: list[dict] = []

    for ingredient in ingredients:
        updated = dict(ingredient)
        raw_quantity = ingredient.get("quantity")
        if isinstance(raw_quantity, (int, float)):
            multiplier = calculate_ingredient_multiplier(
                str(ingredient.get("category", "other")),
                base_servings,
                clamped_servings,
            )
            new_quantity, display_text = format_metric_quantity(
                float(raw_quantity) * multiplier,
                str(ingredient.get("unit", "")),
            )
            updated["quantity"] = new_quantity
            updated["display_quantity_si"] = display_text
        scaled_ingredients.append(updated)

    return {
        "type": "scale_servings",
        "target_servings": clamped_servings,
        "ingredients": scaled_ingredients,
    }


def show_video_moment(
    youtube_video_id: str,
    timestamp_seconds: int,
    label_si: str,
) -> dict:
    clamped_seconds = max(0, int(timestamp_seconds))
    return {
        "type": "show_video_moment",
        "timestamp_seconds": clamped_seconds,
        "label_si": label_si,
        "video_url": build_youtube_timestamp_url(youtube_video_id, clamped_seconds),
    }


def lookup_kitchen_kb(
    culinary_rules: dict,
    query: str,
    category: str = "all",
) -> dict:
    normalized_query = (query or "").strip().lower()
    normalized_category = (category or "all").strip().lower()
    query_tokens = {
        token for token in TOKEN_PATTERN.findall(normalized_query) if len(token) >= 2
    }

    matches: list[dict[str, str]] = []

    def _score_text(candidate_text: str) -> int:
        lowered = candidate_text.lower()
        if normalized_query and normalized_query in lowered:
            return 100
        if not query_tokens:
            return 0
        candidate_tokens = set(TOKEN_PATTERN.findall(lowered))
        overlap = len(query_tokens & candidate_tokens)
        substring_hits = sum(1 for tok in query_tokens if tok in lowered)
        return overlap * 10 + substring_hits * 3

    def _collect_mapping(section_name: str, items: dict) -> None:
        scored: list[tuple[int, str, str]] = []
        for key, value in items.items():
            score = _score_text(f"{key} {value}")
            if score > 0:
                scored.append((score, str(key), str(value)))
        scored.sort(key=lambda entry: entry[0], reverse=True)
        for _, key, value in scored[:6]:
            matches.append(
                {
                    "section": section_name,
                    "item": key,
                    "guidance_si": value,
                }
            )

    if normalized_category in ("all", "substitution"):
        _collect_mapping(
            "substitution",
            culinary_rules.get("ingredient_substitutions", {}),
        )
    if normalized_category in ("all", "equipment"):
        _collect_mapping(
            "equipment",
            culinary_rules.get("equipment_alternatives", {}),
        )
    if normalized_category in ("all", "unit"):
        _collect_mapping(
            "unit",
            culinary_rules.get("unit_conversions", {}),
        )

    safety_rules = [
        str(rule) for rule in culinary_rules.get("food_safety_rules", [])
    ]
    matched_safety = [
        rule for rule in safety_rules if _score_text(rule) > 0
    ]
    if normalized_category == "safety":
        for rule in (matched_safety or safety_rules)[:4]:
            matches.append(
                {
                    "section": "safety",
                    "item": "food_safety",
                    "guidance_si": rule,
                }
            )

    matches = matches[:6]
    if not matches:
        return {
            "matches": [],
            "safety_reminders": (matched_safety or safety_rules[:2])[:3],
            "note": (
                "No exact KB match; provide a safe, practical Sri Lankan home-kitchen "
                "alternative that preserves food safety and clearly warns about allergens or doneness."
            ),
        }

    return {
        "matches": matches,
        "safety_reminders": matched_safety[:3],
    }


CHEF_ASSISTANT_TOOLS = types.Tool(
    function_declarations=[
        types.FunctionDeclaration(
            name="lookup_kitchen_kb",
            description=(
                "Search the Sri Lankan kitchen knowledge base for ingredient substitutes, "
                "kitchen equipment alternatives (e.g., cooking without an oven or blender), "
                "metric unit conversions, and food-safety rules."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "query": types.Schema(
                        type=types.Type.STRING,
                        description="Ingredient, tool, or safety topic in English or Sinhala (e.g., 'buttermilk', 'no oven', 'cumin', 'raw egg').",
                    ),
                    "category": types.Schema(
                        type=types.Type.STRING,
                        description="Filter category: 'substitution', 'equipment', 'safety', 'unit', or 'all'.",
                    ),
                },
                required=["query"],
            ),
        ),
        types.FunctionDeclaration(
            name="scale_servings",
            description=(
                "Recalculate all recipe ingredient quantities for a new number of servings. "
                "Call this when the cook asks to adjust quantities for a specific number of people or double/halve portions."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "target_servings": types.Schema(
                        type=types.Type.INTEGER,
                        description="Target number of people or servings (1 to 50).",
                    ),
                },
                required=["target_servings"],
            ),
        ),
        types.FunctionDeclaration(
            name="modify_recipe",
            description=(
                "Edit the active recipe's Sinhala ingredients, steps, or kitchen note live when the cook "
                "explicitly requests a change such as mild/spicier spice level, ingredient swap (e.g. coconut oil), "
                "removing an ingredient (e.g. no garlic), low salt, simplifying/shortening steps, or adding a note."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "change_label_si": types.Schema(
                        type=types.Type.STRING,
                        description="Short 2 to 4 word Sinhala badge describing the change (e.g., 'සැර අඩුයි', 'පොල් තෙල්', 'සරල පියවර').",
                    ),
                    "modification_instruction": types.Schema(
                        type=types.Type.STRING,
                        description="Clear instruction of what to change in the recipe ingredients, steps, or note.",
                    ),
                },
                required=["change_label_si", "modification_instruction"],
            ),
        ),
        types.FunctionDeclaration(
            name="reset_recipe_to_default",
            description=(
                "Restore the recipe ingredients, steps, servings, and audio back to the original default version. "
                "Call this when the cook asks to reset, undo all changes, or go back to the original recipe."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={},
            ),
        ),
        types.FunctionDeclaration(
            name="show_video_moment",
            description=(
                "Surface a one-tap button for the cook to jump directly to a specific timestamp "
                "in the original YouTube video for a visual technique check."
            ),
            parameters=types.Schema(
                type=types.Type.OBJECT,
                properties={
                    "timestamp_seconds": types.Schema(
                        type=types.Type.INTEGER,
                        description="Exact timestamp in seconds in the YouTube video.",
                    ),
                    "label_si": types.Schema(
                        type=types.Type.STRING,
                        description="Short Sinhala button label describing the video moment.",
                    ),
                },
                required=["timestamp_seconds", "label_si"],
            ),
        ),
    ]
)
