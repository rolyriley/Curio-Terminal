/**
 * Starter IGCSE / Robotics quick-reference formulas, SI prefixes, gas tests & solubility rules.
 */

export const STARTER_FORMULAS = [
  // Physics
  { id: 'phy-speed', subject: 'Physics', category: 'Kinematics', title: 'Acceleration & SUVAT', latex: 'v = u + at, \\quad s = ut + \\tfrac{1}{2}at^2, \\quad v^2 = u^2 + 2as', note: 'Constant acceleration only.' },
  { id: 'phy-fnet', subject: 'Physics', category: 'Forces', title: "Newton's 2nd Law", latex: 'F_{\\text{net}} = ma, \\quad p = mv, \\quad J = F\\Delta t = \\Delta p', note: 'Remember direction signs (+ / -).' },
  { id: 'phy-torque', subject: 'Physics', category: 'Forces', title: 'Moment / Torque', latex: '\\tau = F d_{\\perp}', note: 'Use perpendicular distance from pivot (m).' },
  { id: 'phy-centripetal', subject: 'Physics', category: 'Circular', title: 'Centripetal Force', latex: 'F_c = \\frac{mv^2}{r} = m\\omega^2 r', note: 'Always points toward centre of circle.' },
  { id: 'phy-energy', subject: 'Physics', category: 'Energy', title: 'Work, KE & GPE', latex: 'W = Fd, \\quad E_k = \\tfrac{1}{2}mv^2, \\quad E_p = mgh', note: 'P = W/t = Fv; η = useful/total × 100%.' },
  { id: 'phy-density', subject: 'Physics', category: 'Matter', title: 'Density & Pressure', latex: '\\rho = \\frac{m}{V}, \\quad P = \\frac{F}{A}, \\quad \\Delta P = \\rho g h', note: 'Convert cm³→m³ (×10⁻⁶) and g→kg.' },
  { id: 'phy-ohms', subject: 'Physics', category: 'Electricity', title: "Ohm's Law & Power", latex: 'V = IR, \\quad P = IV = I^2R = \\frac{V^2}{R}, \\quad Q = It', note: 'Series: R_t=ΣR; Parallel: 1/R_t=Σ(1/R).' },
  { id: 'phy-waves', subject: 'Physics', category: 'Waves', title: 'Wave Equation & Snell', latex: 'v = f\\lambda, \\quad n = \\frac{\\sin i}{\\sin r} = \\frac{c}{v} = \\frac{1}{\\sin c}', note: 'Total internal reflection when i > c (dense→less dense).' },
  { id: 'phy-si', subject: 'Physics', category: 'SI Prefixes', title: 'SI Unit Multipliers', latex: 'n=10^{-9},\\; \\mu=10^{-6},\\; m=10^{-3},\\; k=10^{3},\\; M=10^{6},\\; G=10^{9}', note: 'T=10¹², p=10⁻¹², c=10⁻².' },

  // Maths & Add Maths
  { id: 'math-quad', subject: 'Maths', category: 'Algebra', title: 'Quadratic Formula & Discriminant', latex: 'x = \\frac{-b \\pm \\sqrt{b^2 - 4ac}}{2a}, \\quad \\Delta = b^2 - 4ac', note: 'Δ>0: 2 real roots; Δ=0: tangent/equal; Δ<0: none.' },
  { id: 'math-trig', subject: 'Maths', category: 'Trigonometry', title: 'Sine & Cosine Rules', latex: '\\frac{a}{\\sin A}=\\frac{b}{\\sin B}, \\quad a^2=b^2+c^2-2bc\\cos A', note: 'Area = ½ab sin C.' },
  { id: 'math-pyth', subject: 'Maths', category: 'Add Maths', title: 'Trig Identities', latex: '\\sin^2\\theta + \\cos^2\\theta = 1, \\quad 1+\\tan^2\\theta = \\sec^2\\theta, \\quad \\tan\\theta = \\frac{\\sin\\theta}{\\cos\\theta}', note: 'Keep calculator in RAD for calculus.' },
  { id: 'math-log', subject: 'Maths', category: 'Add Maths', title: 'Logarithm Laws', latex: '\\log(ab)=\\log a+\\log b, \\quad \\log(a^k)=k\\log a, \\quad \\log_a b=\\frac{\\ln b}{\\ln a}', note: 'Argument must be > 0.' },
  { id: 'math-diff', subject: 'Maths', category: 'Calculus', title: 'Product & Quotient Rule', latex: '(uv)\'=u\'v+uv\', \\quad \\left(\\frac{u}{v}\\right)\'=\\frac{u\'v-uv\'}{v^2}', note: 'Chain rule: dy/dx = (dy/du)(du/dx).' },
  { id: 'math-int', subject: 'Maths', category: 'Calculus', title: 'Power Rule Integration', latex: '\\int x^n\\,dx = \\frac{x^{n+1}}{n+1}+C \\quad (n\\neq -1)', note: 'For n=-1: ∫(1/x)dx = ln|x| + C.' },
  { id: 'math-apgp', subject: 'Maths', category: 'Series', title: 'AP & GP Sums', latex: 'S_n^{\\text{AP}}=\\frac{n}{2}(2a+(n-1)d), \\quad S_\\infty^{\\text{GP}}=\\frac{a}{1-r}\\;(|r|<1)', note: 'nth term: AP a+(n-1)d; GP ar^(n-1).' },

  // Chemistry
  { id: 'chem-moles', subject: 'Chemistry', category: 'Stoichiometry', title: 'Mole Relationships', latex: 'n = \\frac{m}{M_r} = cV_{\\text{dm}^3} = \\frac{V_{\\text{gas}}}{24\\,\\text{dm}^3}', note: '24 dm³/mol at r.t.p.; Avogadro L = 6.02×10²³.' },
  { id: 'chem-energy', subject: 'Chemistry', category: 'Energetics', title: 'Calorimetry & ΔH', latex: 'Q = mc\\Delta T, \\quad \\Delta H = \\Sigma E_{\\text{broken}} - \\Sigma E_{\\text{formed}}', note: 'Exothermic ΔH < 0; endothermic ΔH > 0.' },
  { id: 'chem-ions', subject: 'Chemistry', category: 'Common Ions', title: 'Essential Polyatomic Ions', latex: '\\text{OH}^-,\\; \\text{NO}_3^-,\\; \\text{CO}_3^{2-},\\; \\text{SO}_4^{2-},\\; \\text{PO}_4^{3-},\\; \\text{NH}_4^+', note: 'Transition metals show variable oxidation states.' },
  { id: 'chem-gases', subject: 'Chemistry', category: 'Gas Tests', title: 'IGCSE Gas Tests', latex: '\\text{H}_2\\!: \\text{lit splint pops} \\;|\\; \\text{O}_2\\!: \\text{glowing relights} \\;|\\; \\text{CO}_2\\!: \\text{limewater milky}', note: 'Cl₂ bleaches damp litmus; NH₃ turns damp red litmus blue; SO₂ decolourises KMnO₄.' },
  { id: 'chem-sol', subject: 'Chemistry', category: 'Solubility Rules', title: 'Salt Solubility Rules', latex: '\\text{All } \\text{Na}^+,\\text{K}^+,\\text{NH}_4^+,\\text{NO}_3^- \\text{ soluble}', note: 'Chlorides soluble (except AgCl, PbCl₂). Sulfates soluble (except BaSO₄, PbSO₄, CaSO₄ slightly). Carbonates insoluble (except Group 1 & NH₄⁺).' },
];

export const FORMULA_SUBJECTS = ['All', 'Physics', 'Maths', 'Chemistry', 'Custom'];
