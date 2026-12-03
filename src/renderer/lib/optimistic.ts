/**
 * 「积极」的进度显示：数字仍由真实进度和真实速度驱动，只是读起来更快一点。
 *
 * 显示进度 d(p) = p + A·p·(1−p)²，p 为真实进度（0~1）：
 *   - 两端与真实值重合：d(0) = 0、d(1) = 1，不会提前显示走满
 *   - 单调递增：真实进度涨它就涨，永不倒退
 *   - 开头走得快（真实的 1+A 倍），中段稍慢（最低约 1−A/3 倍），
 *     结尾回到与真实同速，不会「卡在 99%」
 *   - A = 0.8 时最多领先约 12 个百分点：真实 33% 显示 45%，真实 50% 显示 60%
 *
 * A = 0 即完全真实。
 */
const LEAD = 0.8

export function displayProgress(real: number): number {
  const p = Math.min(Math.max(real, 0), 1)
  return p + LEAD * p * (1 - p) ** 2
}

/**
 * 「快升慢降」的平滑速度，每秒喂一次真实速度：
 * 变快时很快跟上（半衰约 1 秒），变慢时缓慢回落（半衰约 7 秒），
 * 偶尔掉速不会让剩余时间猛涨；真的持续变慢，十几秒后也会如实反映。
 */
export function smoothSpeed(previous: number, sample: number): number {
  const rate = sample > previous ? 0.5 : 0.1
  return previous + (sample - previous) * rate
}

/**
 * 剩余时间（秒）。先按平滑速度算出「下完整个种子要多久」，
 * 再用软上限把它压到 12 小时左右：
 *   全程 ≤ 6 小时几乎不变（6 小时 → 5 小时 55 分），
 *   12 小时 → 约 10 小时，24 小时 → 约 11 小时 50 分，再慢也不超过 12 小时。
 * 剩余时间 = 显示的剩余比例 × 这个全程时间，跟着进度条一起往下走，
 * 下完之前不会提前归零。没有速度数据（还没开始或已暂停）时返回 0，显示「--」。
 */
const SOFT_CAP = 12 * 3600

export function remainingSeconds(
  shown: number,
  totalLength: number,
  speed: number
): number {
  if (speed <= 0 || totalLength <= 0) return 0
  // 等价于 (全程⁻⁴ + 上限⁻⁴)^(−1/4)，写成这样速度再小也不会溢出
  const fullTime =
    SOFT_CAP / (1 + ((SOFT_CAP * speed) / totalLength) ** 4) ** 0.25
  return (1 - shown) * fullTime
}
