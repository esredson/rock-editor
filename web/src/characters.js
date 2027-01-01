// Characters that phone keyboards don't have, or hide well. After a change, run fonts/make-symbols.py.
export const CHARACTERS = [
  ["Arrows", "→ ← ↑ ↓ ↔ ↕ ↗ ↘ ↙ ↖ ⇒ ⇐ ⇑ ⇓ ⇔ ⇕ ⟶ ⟵ ⟷ ⟹ ⟸ ⟺ ↦ ↩ ↪ ↰ ↱ ↲ ↳ ↴ ↵ ↺ ↻ ⟲ ⟳ ⇄ ⇆ ⇅ ⇵ ↠ ↣ ⇢ ⇠ ⇡ ⇣ ⇨ ⇦ ⇧ ⇩ ➜ ➔ ➤ ▶ ◀ ▲ ▼ ▸ ◂ ▴ ▾"],
  ["Text", "– — … • · ‣ ◦ “ ” „ ‘ ’ ‚ « » ‹ › ′ ″ ¿ ¡ ‽ § ¶ † ‡ ※ ⁂ ° ª º № © ® ™ ℠ ℗ ‰ ‱ ¦ ‖"],
  ["Math", "× ÷ ± ∓ − ≠ ≈ ≡ ≢ ≅ ∼ ∝ ≤ ≥ ≪ ≫ ∞ √ ∛ ∜ ∑ ∏ ∫ ∬ ∮ ∂ ∇ ∆ ∘ ⋅ ∠ ⟂ ∥ ∴ ∵ ∀ ∃ ∄ ∈ ∉ ∋ ∅ ∩ ∪ ⊂ ⊃ ⊆ ⊇ ⊄ ¬ ∧ ∨ ⊕ ⊗ ⊢ ⊨ ⌈ ⌉ ⌊ ⌋ ⟨ ⟩ ℕ ℤ ℚ ℝ ℂ"],
  ["Numbers", "½ ⅓ ⅔ ¼ ¾ ⅕ ⅖ ⅗ ⅘ ⅙ ⅚ ⅛ ⅜ ⅝ ⅞ ⁰ ¹ ² ³ ⁴ ⁵ ⁶ ⁷ ⁸ ⁹ ⁺ ⁻ ⁼ ⁽ ⁾ ⁿ ₀ ₁ ₂ ₃ ₄ ₅ ₆ ₇ ₈ ₉ ₊ ₋ ₌ ₍ ₎ ① ② ③ ④ ⑤ ⑥ ⑦ ⑧ ⑨ ⑩"],
  ["Marks", "✓ ✔ ✗ ✘ ☐ ☑ ☒ ★ ☆ ✦ ✧ ✱ ✻ ❖ ● ○ ◉ ◎ ■ □ ▪ ▫ ◆ ◇ ◈ ▬ ▭ ♥ ♡ ♠ ♣ ♦ ♪ ♫ ♩ ♬ ♭ ♮ ♯ ☎ ✉ ✎ ✂ ⚑ ⚐ ⚠ ☀ ☁ ☂ ☽ ☾ ♀ ♂"],
  ["Keys", "⌘ ⌥ ⌃ ⎇ ⏎ ⌫ ⌦ ⇥ ⇤ ↹ ⇪ ⎋ ␣ ⇞ ⇟ ⌂ ⌨ ⏏"],
  ["Money", "€ £ ¥ ¢ ₿ ₹ ₽ ₩ ₪ ₫ ₺ ₴ ₦ ₱ ₲ ₡ ₵ ₸ ₭ ₮ ƒ ¤"],
  ["Greek", "α β γ δ ε ζ η θ ι κ λ μ ν ξ ο π ρ σ ς τ υ φ χ ψ ω Γ Δ Θ Λ Ξ Π Σ Φ Ψ Ω"],
  ["Letters", "æ Æ œ Œ ø Ø å Å ß ẞ ð Ð þ Þ ł Ł đ Đ ı ə ŋ"],
  ["Lines", "─ │ ┌ ┐ └ ┘ ├ ┤ ┬ ┴ ┼ ╭ ╮ ╰ ╯ ═ ║ ╔ ╗ ╚ ╝ ╠ ╣ ╦ ╩ ╬ ░ ▒ ▓ █ ▀ ▄ ▌ ▐"],
].map(([name, list]) => [name, list.split(" ")]);

// Shown until the person has used some of their own.
export const FIRST_CHARACTERS = [..."→←•—…✓✗°×÷≠≈½²€§"];
