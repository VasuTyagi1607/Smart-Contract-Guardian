import json
import re
import os

class Gatekeeper:
    def __init__(self, source_code_path):
        self.source_code = self._read_file(source_code_path)
        # Patterns that MUST exist for "High Confidence" (Case-Insensitive)
        self.patterns = {
            "reentrancy": [r"\.call", r"\.transfer", r"\.send", r"external"],
            "access-control": [r"onlyOwner", r"require", r"msg\.sender", r"modifier"],
            "tx-origin": [r"tx\.origin"],
            "arithmetic": [r"\+", r"\-", r"\*", r"\/", r"SafeMath"],
            "timestamp": [r"block\.timestamp", r"now"],
            "suicide": [r"selfdestruct", r"suicide"]
        }

    def _read_file(self, path):
        try:
            with open(path, "r", encoding="utf-8") as f:
                return f.read()
        except:
            return ""

    def _norm_search(self, text):
        """Whitespace-insensitive search: the code tokens must appear in order in
        the source, but indentation / line breaks may differ."""
        text = (text or "").strip()
        if not text or text == "N/A":
            return None
        toks = [re.escape(t) for t in re.split(r"\s+", text) if t]
        if not toks:
            return None
        pattern = r"\s*".join(toks)
        try:
            return re.search(pattern, self.source_code, re.IGNORECASE)
        except re.error:
            return None

    def _fuzzy_search(self, snippet):
        """Finds the cited code even if the AI reformatted whitespace.

        1) try the whole snippet (whitespace-insensitive);
        2) fall back to the longest significant single line of the citation.
        A genuinely hallucinated snippet still matches nothing - its tokens are
        not present in the source in order.
        """
        if not snippet or snippet == "N/A":
            return None
        m = self._norm_search(snippet)
        if m:
            return m
        for line in sorted((l.strip() for l in snippet.splitlines()), key=len, reverse=True):
            if len(line) >= 12:
                m = self._norm_search(line)
                if m:
                    return m
        return None

    def _calculate_line(self, match):
        """Math: Count newlines before the match start."""
        return self.source_code[:match.start()].count('\n') + 1

    def validate_report(self, json_path, is_logic=False):
        if not os.path.exists(json_path): return
        print(f"🔒 Gatekeeper: Validating {'Logic' if is_logic else 'Code'} Findings...")

        try:
            with open(json_path, 'r', encoding='utf-8') as f:
                data = json.load(f)
        except:
            return

        key = "logic_vulnerabilities" if is_logic else "verified_vulnerabilities"
        original_issues = data.get(key, [])
        validated_issues = []

        for issue in original_issues:
            snippet = issue.get("code_citation", "N/A")
            check_name = issue.get("original_check" if not is_logic else "title", "").lower()

            match = self._fuzzy_search(snippet)

            if not match:
                if is_logic:
                    # Logic bugs are abstract, so we keep them but mark for review
                    issue["confidence"] = "Manual Review"
                    issue["gatekeeper_note"] = "Logic finding: Verbatim code snippet match failed. Verify logic manually."
                    issue["line_number"] = "Global/Logic"
                    validated_issues.append(issue)
                    continue

                # Static finding whose re-typed citation didn't match. If Slither
                # itself localised it, it is NOT a hallucination — Slither really
                # flagged that line. Trust Slither's line (the recall floor) rather
                # than deleting a real finding over a whitespace/paraphrase mismatch.
                sline = issue.get("slither_line")
                if isinstance(sline, int):
                    issue["line_number"] = sline
                    issue["confidence"] = issue.get("confidence") or "Slither-grounded"
                    issue["gatekeeper_note"] = "Citation unmatched; kept on Slither's own line."
                    validated_issues.append(issue)
                    continue

                # No code match and no Slither anchor → genuine hallucination.
                print(f"   -> ❌ Rejected Hallucination: {check_name[:30]}...")
                continue

            # Match found
            line_no = self._calculate_line(match)
            issue["line_number"] = line_no
            issue["confidence"] = "Confident"
            issue["gatekeeper_note"] = "Code match confirmed."
            validated_issues.append(issue)

        data[key] = validated_issues
        with open(json_path, 'w', encoding='utf-8') as f:
            json.dump(data, f, indent=2)