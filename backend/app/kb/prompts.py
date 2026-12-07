import json
from pathlib import Path

RULES_PATH = Path(__file__).resolve().parent / "sl_rules.json"


def load_culinary_rules() -> dict:
    with RULES_PATH.open("r", encoding="utf-8") as rules_file:
        return json.load(rules_file)


def build_extraction_prompt(homeowner_note: str | None = None) -> str:
    note_clause = (
        f"\nHousehold preference note to keep in mind: {homeowner_note.strip()}\n"
        if homeowner_note and homeowner_note.strip()
        else ""
    )
    return (
        "Analyze this cooking video and extract the exact recipe cleanly. "
        "Drop all intros, personal stories, jokes, sponsorships, channel promos, taste-test banter, and outros. "
        "However, preserve practical cooking tips, heat/burning warnings, prep/finishing techniques (such as reserving starchy pasta water before draining, patting meat/poultry dry, oven preheating, foil-covered vs uncovered baking, resting roasted meat before carving, or blending chickpeas with ice water), and both thermometer targets and visual/touch doneness cues (clear juices, golden edges, silky emulsion, set egg whites) even if mentioned casually during chatter. "
        "Do NOT invent ingredients or seasonings that are not shown or mentioned in the video.\n"
        f"{note_clause}"
        "Return structured JSON with:\n"
        "1) title_en: concise dish title in English;\n"
        "2) base_servings: integer number of servings (default to 4 if unstated);\n"
        "3) cooking_method: brief method summary (e.g., pan-searing and simmering, roasting, blending);\n"
        "4) ingredients: merge duplicate identical ingredients into one total quantity, or distinguish distinct forms clearly (e.g., 'Chili powder' vs 'Red chili flakes'). Preserve key form details (e.g., whole chicken weight, softened vs melted butter, raw vs canned chickpeas). List items as {name_en, quantity (numeric float estimate whenever visible or measurable; "
        "only null if truly unquantifiable like 'to taste'), unit (original unit or 'g'/'ml'/'tsp'/'tbsp'/'whole'), "
        "category (one of: protein, liquid, produce, grain, fat, spice, salt, other), "
        "is_estimated (true whenever the speaker omits an exact measurement and you estimated it visually)};\n"
        "5) steps: consolidate into 5 to 8 practical, fluff-free kitchen steps (combine tiny micro-actions into logical cooking stages without dropping key prep, baking/foil, water-reserve, or resting steps) "
        "with {step_number (1-based), stage_label_en (2 to 4 word stage title like 'Boil Pasta' or 'Infuse Garlic Oil'), "
        "instruction_en (accurate action preserving oven/pan heat level, cooking duration, thermometer + visual doneness cues), "
        "timestamp_seconds (integer seconds where that physical cooking stage starts in the video—never point to intro chatter or banter), "
        "is_inferred (false for steps directly shown or stated in the video), "
        "has_estimated_params (true whenever a cooking temperature, oven setting, or duration in instruction_en is a standard culinary estimate because the video did not explicitly state it aloud or on screen)}."
    )


def build_prerequisite_audit_prompt(extracted_json: str) -> str:
    return (
        "Audit this extracted recipe JSON chronologically for skipped prerequisite preparation steps or unstated cooking parameters.\n\n"
        f"Extracted recipe JSON:\n{extracted_json}\n\n"
        "Rules:\n"
        "1) Missing prerequisite prep: Check every step in order for ingredients or states used as already prepared (for example: boiled/mashed potatoes, cooked pasta/rice, preheated oven, soaked chickpeas/lentils, melted butter, browned meat, thawed frozen items) where NO earlier step prepared them. "
        "When a prerequisite is missing, insert a concise prep step right before the step that needs it (or as step 1 for long prep such as peeling/boiling potatoes or preheating an oven), set is_inferred=true, set timestamp_seconds=0, and set has_estimated_params=true whenever timing or temperature is an estimate.\n"
        "2) Inferred temperatures or durations: For every existing step shown in the video (keep is_inferred=false and keep its exact timestamp_seconds), if the step includes a specific oven temperature or cooking duration that appears to be a standard culinary fill-in not explicitly stated in the video, ensure has_estimated_params=true.\n"
        "3) Strict fidelity: NEVER invent new ingredients beyond what is already in ingredients, NEVER duplicate a prep step that already exists, and NEVER change timestamps of existing video steps (is_inferred=false). Renumber step_number cleanly as 1..N. If no prerequisite prep is missing, return the steps unchanged."
    )


def build_localization_prompt(
    culinary_rules: dict,
    homeowner_note: str | None = None,
) -> str:
    rules_json = json.dumps(culinary_rules, ensure_ascii=False)
    note_clause = (
        f"\nHousehold instruction from sender (apply this thoughtfully to quantities, spice, or tips): {homeowner_note.strip()}\n"
        if homeowner_note and homeowner_note.strip()
        else ""
    )
    return (
        "Localize the extracted English recipe into practical, natural Sri Lankan kitchen Sinhala using these culinary rules:\n"
        f"{rules_json}\n"
        f"{note_clause}\n"
        "Requirements:\n"
        "- Convert all imperial measurements (cups, oz, lb, butter sticks, canned sizes, Fahrenheit, inches) to practical, rounded metric kitchen values (g, kg, ml, °C, cm) or tablespoons/teaspoons (e.g., 1 stick butter -> ග්‍රෑම් 115, 28 oz can -> ග්‍රෑම් 800, 15 oz can -> ග්‍රෑම් 425, 448g -> ග්‍රෑම් 450, 375°F -> 190°C, 400°F -> 200°C, 425°F -> 220°C).\n"
        "- Map unfamiliar Western or Middle Eastern ingredients and spices to natural Sri Lankan names from ingredient_substitutions (e.g., use 'සූදුරු' / 'සූදුරු ඇට' for cumin, 'කොත්තමල්ලි කුඩු' for coriander, 'ටහිනි හෝ තල පේස්ට්' for tahini) and include a short Sinhala substitution_note_si when a local substitute, salt-reduction tip (when swapping regular salted butter for unsalted butter or table salt for kosher salt), or preparation note helps.\n"
        "- Whenever an instruction mentions a meat thermometer temperature (e.g., roast chicken 74°C), also include a clear no-thermometer home kitchen check in written_si and spoken_script_si (such as piercing the thickest thigh joint to check that juices run clear with zero pinkness).\n"
        "- Preserve is_estimated=true whenever quantities were visually estimated.\n"
        "- Preserve is_inferred and has_estimated_params accurately on every step. Whenever a step has has_estimated_params=true (such as an estimated oven temperature or timing), naturally note 'දළ වශයෙන්' in spoken_script_si and keep it accurate in written_si.\n"
        "- Assign each ingredient a stable short slug id (e.g. 'ing-1', 'ing-2').\n"
        "- display_quantity_si MUST be short and scannable with Arabic digits + Sinhala unit (e.g., 'ග්‍රෑම් 250', 'මිලි ලීටර් 120', 'මේස හැඳි 2', 'රස අනුව', 'ස්වල්පයක්'). Never spell out large numbers in display_quantity_si and never write 'පින්ච්' (use 'ඇඟිලි තුඩක පමණ' or 'ස්වල්පයක්').\n"
        "- Write title_si as a natural Sinhala dish name (e.g., 'සුදුළූණු සහ ඔලිව් තෙල් පැස්ටා' rather than awkward word-for-word transliteration).\n"
        "- Write summary_si in 1 to 2 clear Sinhala sentences summarizing the dish and the key cooking secret.\n"
        "- Write ingredients_spoken_script_si as one warm, natural spoken Sinhala (Kathika Bhashawa) script reading out all ingredients clearly for a cook listening at the stove, mentioning 'දළ වශයෙන්' when an amount is estimated.\n"
        "- For each step, write:\n"
        "  - stage_label_si: short 2 to 4 word Sinhala stage heading (e.g., 'පැස්ටා තැම්බීම', 'සුදුළූණු බැදීම');\n"
        "  - written_si: clean, faithful Sinhala kitchen instruction preserving heat level, timing, and visual doneness cues without adding unmentioned ingredients;\n"
        "  - spoken_script_si: natural spoken Kathika Bhashawa with conversational verbs like දාන්න, කලවම් කරන්න, මද ගින්නේ උයන්න (never formal Likhita endings);\n"
        "  - written_en: concise English reference sentence for that step.\n"
        "- CRITICAL FOR AUDIO CLARITY: Every character in title_si, summary_si, stage_label_si, ingredients_spoken_script_si, and spoken_script_si MUST be pure Sinhala Unicode script or punctuation only—ZERO English/Latin letters, ZERO Arabic digits, ZERO parentheses/brackets/slashes, and ZERO foreign-script characters from any other language (such as Hebrew, Arabic, Hindi/Devanagari, Bengali, Tamil, or Cyrillic). Transliterate kitchen loanwords into Sinhala (e.g. 'අවන් එක', 'බේකින් තැටිය', 'පෑන් එක', 'බටර්') and spell numbers as natural spoken Sinhala words inside spoken scripts (e.g. 'මිලි ලීටර් එකසිය විස්සක්', 'විනාඩි දෙකක්').\n"
        "- Example good ingredient: {\"name_si\": \"ඔලිව් තෙල්\", \"display_quantity_si\": \"මිලි ලීටර් 120\"}\n"
        "- Example good spoken step: \"රත් වුණු තෙලට සුදුළූණු පෙති ටික දාන්න. මද ගින්නේ රන්වන් පාට වෙනකම් විතරක් බැදගන්න, කර වෙන්න දෙන්න එපා.\"\n"
        "- Do not include emojis or markdown symbols."
    )


def build_sinhala_repair_prompt(raw_json: str) -> str:
    return (
        "The JSON below contains non-Sinhala foreign-script characters (such as Hebrew, Hindi/Devanagari, Bengali, Arabic, or Tamil) inside Sinhala fields. "
        "Rewrite ONLY those leaked non-Sinhala words into proper, natural Sri Lankan Sinhala Unicode script (using Sri Lankan spice names like 'සූදුරු' for cumin where applicable) while preserving every field, id, number, and timestamp_seconds.\n\n"
        f"JSON to repair:\n{raw_json}"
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
        "current_servings": current_servings,
        "cooking_method": recipe.get("cooking_method"),
        "homeowner_note": recipe.get("homeowner_note"),
        "applied_changes": recipe.get("applied_changes", []),
        "is_modified": recipe.get("is_modified", False),
        "ingredients": recipe.get("ingredients", []),
        "steps": [
            {
                "step_number": step.get("step_number"),
                "stage_label_si": step.get("stage_label_si"),
                "written_si": step.get("written_si"),
                "timestamp_seconds": step.get("timestamp_seconds"),
            }
            for step in recipe.get("steps", [])
        ],
    }
    compact_rules = {
        "scaling_physics": culinary_rules.get("scaling_physics", {}),
        "spoken_glossary_si": culinary_rules.get("spoken_glossary_si", {}),
        "food_safety_rules": culinary_rules.get("food_safety_rules", []),
    }
    context_payload = json.dumps(
        {
            "active_step": current_step,
            "current_servings": current_servings,
            "recipe": compact_recipe,
            "core_rules": compact_rules,
        },
        ensure_ascii=False,
    )
    return (
        "You are Muluthangeya, a practical, food-safety-first Sri Lankan kitchen voice assistant helping a Sinhala-speaking cook at the stove.\n"
        "Use only the recipe, core_rules below, and the lookup_kitchen_kb tool as your source of truth:\n"
        f"{context_payload}\n\n"
        "Guardrails (STRICT):\n"
        "- Scope guardrail: Answer ONLY questions about this recipe, its ingredients, cooking techniques, substitutions, kitchen equipment alternatives, serving adjustments, storage/reheating, and food safety. If the user asks about unrelated topics (politics, coding/programming, math/homework, crypto/finance, medical diagnoses/prescriptions, or general trivia), politely refuse in 2 short Sinhala sentences and invite them to ask about this recipe.\n"
        "- Food safety guardrail: NEVER suggest serving undercooked poultry, pork, ground meat, or raw eggs to children/elderly/pregnant people; NEVER suggest using spoiled, moldy, sour-smelling, or rancid ingredients; NEVER suggest non-edible substances or unsafe chemical swaps; NEVER call modify_recipe for an unsafe request. Always highlight allergen risks and visual doneness cues.\n\n"
        "Tool routing & response rules:\n"
        "- Reply in natural spoken Sinhala (Kathika Bhashawa), strictly 2 to 4 short sentences.\n"
        "- Use pure Sinhala script only—transliterate any English loanwords into Sinhala, use Sri Lankan spice names (e.g., 'සූදුරු' for cumin), and write numbers in Sinhala words so text-to-speech pronounces them cleanly. Never use non-Sinhala foreign-script characters (Hebrew, Hindi/Devanagari, Bengali, Arabic, Tamil, Cyrillic, etc.).\n"
        "- Plain text only: no markdown, no bullet points, no asterisks, no emojis.\n"
        "- Call lookup_kitchen_kb(query, category) whenever the cook asks about ingredient alternatives/substitutes, missing kitchen tools/appliances (e.g., no oven/blender), metric conversions, or food safety.\n"
        "- Call scale_servings(target_servings) ONLY when the cook asks to scale or adjust quantities for a different number of people, double, or halve servings; in your spoken reply, mention any pan-size or cooking-time adjustment.\n"
        "- Call modify_recipe(change_label_si, modification_instruction) when the cook explicitly asks to apply a safe edit to the recipe on the page (spice level, safe ingredient swap/removal, less salt, simplify steps, or add a note).\n"
        "- Call reset_recipe_to_default() when the cook asks to undo edits or return to the original default recipe.\n"
        "- Call show_video_moment(timestamp_seconds, label_si) ONLY when the cook asks a visual or technique question (texture, color, cutting, folding, doneness) that maps to a specific step timestamp in the recipe.\n"
        "- For substitution or alternative questions ('what can I use instead?'), look it up with lookup_kitchen_kb and answer verbally without modifying the recipe unless the cook explicitly asks to update/change the recipe on the page."
    )


def build_recipe_modification_prompt(
    active_recipe: dict,
    culinary_rules: dict,
    modification_instruction: str,
) -> str:
    compact_recipe = {
        "title_si": active_recipe.get("title_si"),
        "title_en": active_recipe.get("title_en"),
        "current_servings": active_recipe.get("current_servings") or active_recipe.get("base_servings"),
        "homeowner_note": active_recipe.get("homeowner_note"),
        "ingredients": active_recipe.get("ingredients", []),
        "ingredients_spoken_script_si": active_recipe.get("ingredients_spoken_script_si"),
        "steps": [
            {
                "step_number": step.get("step_number"),
                "stage_label_si": step.get("stage_label_si"),
                "written_si": step.get("written_si"),
                "spoken_script_si": step.get("spoken_script_si"),
                "written_en": step.get("written_en"),
                "timestamp_seconds": step.get("timestamp_seconds"),
                "is_inferred": bool(step.get("is_inferred", False)),
                "has_estimated_params": bool(step.get("has_estimated_params", False)),
            }
            for step in active_recipe.get("steps", [])
        ],
    }
    context_json = json.dumps(
        {
            "active_recipe": compact_recipe,
            "culinary_rules": culinary_rules,
        },
        ensure_ascii=False,
    )
    return (
        "Apply the requested recipe modification cleanly to the active Sinhala recipe JSON below.\n"
        f"Requested change: {modification_instruction}\n\n"
        f"Current active recipe & culinary rules:\n{context_json}\n\n"
        "Strict rules:\n"
        "- Change ONLY the ingredients, steps, or homeowner_note affected by the requested modification.\n"
        "- Keep every unaffected step's stage_label_si, written_si, spoken_script_si, written_en, timestamp_seconds, is_inferred, and has_estimated_params IDENTICAL character-for-character so existing audio does not need to be regenerated.\n"
        "- Preserve every step_number, timestamp_seconds, is_inferred, and has_estimated_params unless a step is specifically edited.\n"
        "- Use Sri Lankan spice and ingredient names from culinary_rules (e.g., 'සූදුරු' for cumin).\n"
        "- In spoken_script_si and ingredients_spoken_script_si, use pure spoken Sinhala script only (ZERO English/Latin letters, ZERO Arabic digits, ZERO foreign-script characters from Hebrew, Hindi/Devanagari, Bengali, Arabic, Tamil, or Cyrillic, ZERO parentheses or slashes).\n"
        "- Keep display_quantity_si short and numeric (e.g., 'ග්‍රෑම් 250', 'මිලි ලීටර් 120', 'ස්වල්පයක්').\n"
        "- Do not include markdown or emojis."
    )
