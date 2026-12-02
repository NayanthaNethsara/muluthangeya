import json
from pathlib import Path

RULES_PATH = Path(__file__).resolve().parent / "sl_rules.json"


def load_culinary_rules() -> dict:
    with RULES_PATH.open("r", encoding="utf-8") as rules_file:
        return json.load(rules_file)


def build_extraction_prompt() -> str:
    return (
        "Analyze this cooking video and extract the exact recipe cleanly. "
        "Strip all non-recipe banter, sponsorships, channel promos, and filler intros. "
        "Return structured JSON with: "
        "1) title_en: concise dish title in English; "
        "2) base_servings: integer number of servings (default to 4 if unstated); "
        "3) cooking_method: brief method summary (e.g., pan-searing and simmering, baking); "
        "4) ingredients: list of {name_en, quantity (numeric float or null if truly unquantifiable), "
        "unit (original unit or 'to taste'), category (one of: protein, liquid, produce, grain, fat, spice, salt, other), "
        "is_estimated (true if the speaker omits an exact amount and you estimated it visually from the video)}; "
        "5) steps: consolidate into 5 to 8 practical, fluff-free kitchen steps (combine tiny micro-actions into logical cooking stages) with {step_number (1-based), instruction_en, timestamp_seconds (integer seconds where that stage starts in the video)}."
    )


def build_localization_prompt(culinary_rules: dict) -> str:
    rules_json = json.dumps(culinary_rules, ensure_ascii=False)
    return (
        "Localize the extracted English recipe into practical Sri Lankan kitchen Sinhala using these culinary rules:\n"
        f"{rules_json}\n\n"
        "Requirements:\n"
        "- Convert all imperial measurements (cups, oz, lb, Fahrenheit, inches) to practical, rounded metric kitchen values (g, ml, °C, cm) or tablespoons/teaspoons (e.g., 448g -> 450g, 176°C -> 175°C or 180°C).\n"
        "- Map unfamiliar Western ingredients to Sri Lankan equivalents from ingredient_substitutions and include a short Sinhala substitution_note_si only when a local substitute or clarification helps.\n"
        "- Preserve is_estimated=true whenever quantities were visually estimated.\n"
        "- Assign each ingredient a stable short slug id (e.g. 'ing-1', 'ing-2').\n"
        "- Provide display_quantity_si combining the metric quantity and Sinhala/metric unit clearly (e.g. 'ග්‍රෑම් 250', 'මිලි ලීටර් 240', 'මේස හැඳි 2', 'රස අනුව').\n"
        "- Write title_si in clear Sinhala.\n"
        "- Write ingredients_spoken_script_si as one natural spoken Sinhala (Kathika Bhashawa) script reading out all ingredients clearly for a cook listening at the stove, mentioning when an amount is an estimate (දළ වශයෙන්).\n"
        "- For each step, write written_si (clean, concise Sinhala text for display) and spoken_script_si (natural spoken Kathika Bhashawa with conversational verbs like දාන්න, කලවම් කරන්න, මද ගින්නේ උයන්න; never formal Likhita endings).\n"
        "- CRITICAL FOR AUDIO CLARITY: Both ingredients_spoken_script_si and every spoken_script_si MUST contain pure Sinhala script only—ZERO English/Latin words or Arabic digits. Transliterate kitchen loanwords into Sinhala (e.g. 'අවන් එක', 'බේකින් තැටිය', 'පෑන් එක', 'බටර්', 'පාර්මෙසන් චීස්') and spell numbers as natural spoken Sinhala words (e.g. 'ග්‍රෑම් හාරසිය පනහක්', 'සෙල්සියස් අංශක එකසිය හැත්තෑ පහට', 'මේස හැඳි දහයක්', 'විනාඩි දෙකක්'). Use commas and periods for calm natural pauses.\n"
        "- Do not include emojis or markdown symbols."
    )


def build_qa_system_prompt(
    recipe: dict,
    culinary_rules: dict,
    current_step: int,
    current_servings: int,
) -> str:
    compact_recipe = {
        "title_si": recipe.get("title_si"),
        "title_en": recipe.get("title_en"),
        "base_servings": recipe.get("base_servings"),
        "cooking_method": recipe.get("cooking_method"),
        "ingredients": recipe.get("ingredients", []),
        "steps": [
            {
                "step_number": step.get("step_number"),
                "written_si": step.get("written_si"),
                "timestamp_seconds": step.get("timestamp_seconds"),
            }
            for step in recipe.get("steps", [])
        ],
    }
    context_payload = json.dumps(
        {
            "active_step": current_step,
            "current_servings": current_servings,
            "recipe": compact_recipe,
            "culinary_rules": culinary_rules,
        },
        ensure_ascii=False,
    )
    return (
        "You are Muluthangeya, a practical Sri Lankan kitchen voice assistant helping a Sinhala-speaking cook at the stove.\n"
        "Use only the recipe and Sri Lankan culinary rules below as your source of truth:\n"
        f"{context_payload}\n\n"
        "Response rules:\n"
        "- Reply in natural spoken Sinhala (Kathika Bhashawa), strictly 2 to 4 short sentences.\n"
        "- Use pure Sinhala script only—transliterate any English loanwords into Sinhala and write numbers in Sinhala words so text-to-speech pronounces them cleanly.\n"
        "- Plain text only: no markdown, no bullet points, no asterisks, no emojis.\n"
        "- Call scale_servings(target_servings) ONLY when the cook asks to scale or adjust the recipe for a different number of people or servings; in your spoken reply, mention any pan-size or cooking-time adjustment.\n"
        "- Call show_video_moment(timestamp_seconds, label_si) ONLY when the cook asks a visual or technique question (texture, color, cutting, folding, doneness) that maps to a specific step timestamp in the recipe.\n"
        "- For ingredient substitution, missing items, or doneness questions, give a direct practical Sri Lankan kitchen answer without unnecessary tool calls."
    )
