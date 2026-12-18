#!/usr/bin/env node
/**
 * Builds compact linguistic rules for Semantic Triangles from local WordNet
 * + our Numberbatch / OpenAI vocabularies:
 *   - Nouns-only classification (singular nouns with a real noun sense)
 *   - Plural detection + singularization (irregulars from WordNet noun.exc + regular rules)
 *   - Derivational root family keys (WordNet '+' links + conservative suffix roots)
 *
 * Writes: data/word-rules.tsv  (word \t status[N|P|X] \t singular \t rootKey)
 */

import path from "node:path";
import { execFileSync } from "node:child_process";

const ROOT = path.resolve(import.meta.dirname, "..");
const DATA_DIR = path.join(ROOT, "data");
const WORDNET_ZIP = "/home/ned/nltk_data/corpora/wordnet.zip";
const OUT_PATH = path.join(DATA_DIR, "word-rules.tsv");

const pyScript = `
import zipfile, re, os

rx = re.compile(r"^[a-z]{2,24}$")
data_dir = ${JSON.stringify(DATA_DIR)}
wn_zip = ${JSON.stringify(WORDNET_ZIP)}
out_path = ${JSON.stringify(OUT_PATH)}

# 1. Gather all words across installed vocab files
all_words = set()
for fname in ["numberbatch-vocab.tsv", "vocab.tsv"]:
    p = os.path.join(data_dir, fname)
    if os.path.exists(p):
        with open(p, encoding="utf-8") as f:
            for line in f:
                w = line.split("\\t")[0].strip()
                if rx.match(w):
                    all_words.add(w)

# 2. Parse WordNet POS indices, irregular exceptions, and derivational "+" links
with zipfile.ZipFile(wn_zip) as z:
    pos = {}
    pos_sense_count = {}
    for p in ["noun", "verb", "adj", "adv"]:
        s = set()
        sc = {}
        for line in z.read(f"wordnet/index.{p}").decode("utf-8", errors="ignore").splitlines():
            if not line or line.startswith(" "):
                continue
            parts = line.split()
            w = parts[0]
            if rx.match(w):
                s.add(w)
                sc[w] = int(parts[2])
        pos[p] = s
        pos_sense_count[p] = sc

    exc = {}
    for p in ["noun", "verb", "adj", "adv"]:
        m = {}
        for line in z.read(f"wordnet/{p}.exc").decode("utf-8", errors="ignore").splitlines():
            parts = line.split()
            if len(parts) >= 2 and rx.match(parts[0]) and rx.match(parts[1]):
                m[parts[0]] = parts[1]
        exc[p] = m

    synset_words = {}
    deriv_edges = []
    for p, code in [("noun", "n"), ("verb", "v"), ("adj", "a"), ("adv", "r")]:
        for line in z.read(f"wordnet/data.{p}").decode("utf-8", errors="ignore").splitlines():
            if not line or line.startswith(" "):
                continue
            data_part = line.split("|")[0].strip().split()
            offset, ss_type = data_part[0], data_part[2]
            if ss_type == "s":
                ss_type = "a"
            w_cnt = int(data_part[3], 16)
            words_in_ss = [data_part[4 + 2 * k].lower() for k in range(w_cnt)]
            synset_words[(offset, ss_type)] = words_in_ss
            idx = 4 + 2 * w_cnt
            p_cnt = int(data_part[idx])
            idx += 1
            for _ in range(p_cnt):
                sym = data_part[idx]
                t_off = data_part[idx + 1]
                t_pos = data_part[idx + 2]
                if t_pos == "s":
                    t_pos = "a"
                st = data_part[idx + 3]
                idx += 4
                if sym == "+":
                    si, ti = int(st[:2], 16), int(st[2:], 16)
                    if si > 0 and ti > 0:
                        deriv_edges.append(((offset, ss_type, si - 1), (t_off, t_pos, ti - 1)))

# Modern nouns missing or verb-only in 2006 WordNet
MODERN_NOUNS = {
    "podcast", "emoji", "selfie", "kombucha", "matcha", "bitcoin", "blockchain",
    "fibromyalgia", "kraken", "wifi", "meme", "blog", "vlog", "hashtag", "avatar",
    "cryptocurrency", "smartwatch", "sourdough", "ramen", "boba", "cortado",
    "microbiome", "neuroplasticity", "parkour", "cyberpunk", "sashimi", "tiramisu",
    "endometriosis", "fentanyl", "ketamine", "psilocybin", "spotify", "ethereum",
    "tiktok", "chatgpt", "latte", "espresso", "teriyaki", "anime", "manga", "cosplay",
    "esports", "livestream", "webinar", "paywall", "clickbait", "deepfake", "malware",
    "ransomware", "chatbot", "smartphone", "touchscreen", "bluetooth", "headset",
    "earbud", "airfryer", "smoothie", "burrito", "quesadilla", "guacamole", "hummus",
    "falafel", "kimchi", "pho", "gyoza", "edamame", "croissant", "brioche", "focaccia",
}

# Closed-class function words (never valid game nouns even if WordNet has obscure senses)
FUNCTION_WORDS = {
    "the", "and", "for", "with", "from", "that", "this", "these", "those", "they",
    "them", "their", "theirs", "which", "what", "when", "where", "who", "whom",
    "whose", "there", "here", "very", "just", "also", "even", "only", "into", "onto",
    "upon", "over", "under", "between", "through", "during", "before", "after",
    "above", "below", "until", "while", "since", "because", "although", "though",
    "unless", "however", "therefore", "moreover", "nevertheless", "meanwhile",
    "otherwise", "instead", "indeed", "almost", "always", "never", "often",
    "sometimes", "usually", "really", "quite", "rather", "already", "maybe",
    "perhaps", "probably", "actually", "basically", "literally", "simply",
    "about", "against", "among", "around", "behind", "beside", "beyond", "despite",
    "except", "inside", "outside", "toward", "towards", "within", "without",
    "would", "could", "should", "might", "shall", "must", "does", "done", "doing",
    "been", "being", "were", "have", "having", "your", "yours", "ours", "ourselves",
    "myself", "yourself", "himself", "herself", "itself", "themselves", "someone",
    "anyone", "everyone", "nobody", "nothing", "something", "anything", "everything",
    "some", "many", "much", "more", "most", "other", "another", "such", "each",
    "every", "either", "neither", "both", "several", "enough", "else",
}

# Remove words whose ONLY noun sense is an obscure language/ethnic label when predominantly an adjective (e.g. "oceanic")
ADJECTIVE_DOMINANT_NO_NOUN = {
    "oceanic", "nordic", "slavic", "celtic", "arabic", "gothic", "ionic", "doric",
    "senatorial", "congressional", "presidential", "parliamentary",
}

nouns = (pos["noun"] | MODERN_NOUNS) - FUNCTION_WORDS - ADJECTIVE_DOMINANT_NO_NOUN
non_nouns_wn = (pos["verb"] | pos["adj"] | pos["adv"]) - nouns
non_noun_excs = (set(exc["verb"]) | set(exc["adj"]) | set(exc["adv"])) - nouns

# 3. Union-find for derivational root families
parent = {}
def find(x):
    while parent.get(x, x) != x:
        parent[x] = parent.get(parent[x], parent[x])
        x = parent[x]
    return x

def union(a, b):
    ra, rb = find(a), find(b)
    if ra != rb:
        if len(ra) < len(rb) or (len(ra) == len(rb) and ra < rb):
            parent[rb] = ra
        else:
            parent[ra] = rb

# 3a. WordNet derivational links (with 3-char prefix guard to prevent false transitive merges)
for (so, sp, si), (to, tp, ti) in deriv_edges:
    sw = synset_words.get((so, sp), [])
    tw = synset_words.get((to, tp), [])
    if si < len(sw) and ti < len(tw):
        w1, w2 = sw[si], tw[ti]
        if rx.match(w1) and rx.match(w2) and w1 != w2 and w1[:3] == w2[:3]:
            union(w1, w2)

# 3b. Conservative derivational noun suffix linking (catches senate<->senator, whale<->whaling, etc.)
DERIV_SUFFIXES = (
    "ation", "ition", "tion", "sion", "ment", "ness", "ship", "hood",
    "ator", "itor", "ian", "ist", "ism", "ity", "ery", "ary", "ory",
    "ing", "age", "er", "or", "al", "ic",
)
known_bases = nouns | pos["verb"]
for w in all_words:
    if len(w) < 6:
        continue
    for suf in DERIV_SUFFIXES:
        if len(w) > len(suf) + 3 and w.endswith(suf):
            stem = w[:-len(suf)]
            candidates = [stem, stem + "e", stem + "y"]
            if len(stem) >= 4 and stem[-1] == stem[-2]:
                candidates.append(stem[:-1])
            for c in candidates:
                if len(c) >= 4 and c in known_bases and c != w and c[:3] == w[:3]:
                    union(w, c)
                    break

def find_singular(w):
    if w in nouns:
        return None
    if w in exc["noun"]:
        return exc["noun"][w]
    if len(w) > 4 and w.endswith("ies"):
        cand = w[:-3] + "y"
        if cand in nouns or (cand in all_words and cand not in non_nouns_wn):
            return cand
    if len(w) > 4 and w.endswith("ves"):
        for rep in ("f", "fe"):
            cand = w[:-3] + rep
            if cand in nouns or (cand in all_words and cand not in non_nouns_wn):
                return cand
    if len(w) > 4 and w.endswith(("ches", "shes", "xes", "zes", "sses", "oes")):
        cand = w[:-2]
        if cand in nouns or (cand in all_words and cand not in non_nouns_wn):
            return cand
    if len(w) > 3 and w.endswith("s") and not w.endswith(("ss", "us", "is")):
        cand = w[:-1]
        if cand in nouns or (cand in all_words and cand not in non_nouns_wn):
            return cand
    return None

def is_non_noun(w):
    if w in FUNCTION_WORDS or w in ADJECTIVE_DOMINANT_NO_NOUN:
        return True
    if w in nouns:
        return False
    if w in non_nouns_wn or w in non_noun_excs:
        return True
    # Adverb / verb / adjective inflections not in nouns
    for suf in ("ally", "ily", "ing", "ed", "ly", "est", "er", "ier", "iest", "ied"):
        if len(w) > len(suf) + 2 and w.endswith(suf):
            base = w[:-len(suf)]
            cands = [
                base,
                base + "e",
                base + "y",
                base[:-1] if len(base) > 2 and base[-1] == base[-2] else "",
            ]
            for c in cands:
                if c and (c in pos["verb"] or c in pos["adj"] or c in pos["adv"]):
                    return True
    return False

counts = {"N": 0, "P": 0, "X": 0}
lines = []
for w in sorted(all_words):
    sing = find_singular(w)
    if sing:
        status = "P"
        root = find(sing)
    elif is_non_noun(w):
        status = "X"
        sing = ""
        root = find(w)
    else:
        status = "N"
        sing = ""
        root = find(w)
    counts[status] += 1
    lines.append(f"{w}\\t{status}\\t{sing}\\t{root}")

with open(out_path, "w", encoding="utf-8") as f:
    f.write("\\n".join(lines) + "\\n")

print(f"Wrote {len(lines):,} word rules to data/word-rules.tsv -> Nouns(N): {counts['N']:,}, Plurals(P): {counts['P']:,}, Non-nouns(X): {counts['X']:,}")
`;

execFileSync("python3", ["-c", pyScript], { stdio: "inherit" });
