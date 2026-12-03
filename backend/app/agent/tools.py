from google.genai import types

from app.schemas import build_youtube_timestamp_url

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


CHEF_ASSISTANT_TOOLS = types.Tool(
    function_declarations=[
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
