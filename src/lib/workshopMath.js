/**
 * Workshop utilities: Filament Spools & MYR print cost, ESP32 DevKit / S3-Zero GPIO maps
 * with duplicate conflict detection, Battery runtime, E24 voltage divider, and AWG/fuse sizing.
 */

export const ESP32_DEVKIT_PINS = Object.freeze([
  { gpio: 0, note: 'Boot button / strapping', flags: ['strapping', 'adc2', 'pwm'] },
  { gpio: 2, note: 'Onboard LED / strapping', flags: ['strapping', 'adc2', 'pwm'] },
  { gpio: 4, note: 'General I/O', flags: ['adc2', 'pwm'] },
  { gpio: 5, note: 'VSPI CS / strapping', flags: ['strapping', 'pwm'] },
  { gpio: 12, note: 'Boot voltage strapping!', flags: ['strapping', 'adc2', 'pwm'] },
  { gpio: 13, note: 'General I/O / PWM', flags: ['adc2', 'pwm'] },
  { gpio: 14, note: 'PWM glitch at boot', flags: ['adc2', 'pwm'] },
  { gpio: 15, note: 'Boot log strapping', flags: ['strapping', 'adc2', 'pwm'] },
  { gpio: 16, note: 'UART2 RX / safe', flags: ['pwm'] },
  { gpio: 17, note: 'UART2 TX / safe', flags: ['pwm'] },
  { gpio: 18, note: 'VSPI SCK / safe', flags: ['pwm'] },
  { gpio: 19, note: 'VSPI MISO / safe', flags: ['pwm'] },
  { gpio: 21, note: 'Default I2C SDA', flags: ['pwm'] },
  { gpio: 22, note: 'Default I2C SCL', flags: ['pwm'] },
  { gpio: 23, note: 'VSPI MOSI / safe', flags: ['pwm'] },
  { gpio: 25, note: 'DAC1 / safe PWM', flags: ['adc2', 'pwm'] },
  { gpio: 26, note: 'DAC2 / safe PWM', flags: ['adc2', 'pwm'] },
  { gpio: 27, note: 'Safe PWM', flags: ['adc2', 'pwm'] },
  { gpio: 32, note: 'ADC1 safe w/ Wi-Fi', flags: ['adc1', 'pwm'] },
  { gpio: 33, note: 'ADC1 safe w/ Wi-Fi', flags: ['adc1', 'pwm'] },
  { gpio: 34, note: 'ADC1 input-only (no pullup)', flags: ['adc1', 'input-only'] },
  { gpio: 35, note: 'ADC1 input-only (no pullup)', flags: ['adc1', 'input-only'] },
  { gpio: 36, note: 'VP / ADC1 input-only', flags: ['adc1', 'input-only'] },
  { gpio: 39, note: 'VN / ADC1 input-only', flags: ['adc1', 'input-only'] },
]);

export const ESP32_S3_ZERO_PINS = Object.freeze([
  { gpio: 1, note: 'ADC1_CH0 / safe PWM', flags: ['adc1', 'pwm'] },
  { gpio: 2, note: 'ADC1_CH1 / safe PWM', flags: ['adc1', 'pwm'] },
  { gpio: 3, note: 'JTAG strapping', flags: ['strapping', 'adc1', 'pwm'] },
  { gpio: 4, note: 'ADC1_CH3 / safe', flags: ['adc1', 'pwm'] },
  { gpio: 5, note: 'ADC1_CH4 / safe', flags: ['adc1', 'pwm'] },
  { gpio: 6, note: 'ADC1_CH5 / safe', flags: ['adc1', 'pwm'] },
  { gpio: 7, note: 'ADC1_CH6 / safe', flags: ['adc1', 'pwm'] },
  { gpio: 8, note: 'ADC1_CH7 / I2C SDA alt', flags: ['adc1', 'pwm'] },
  { gpio: 9, note: 'ADC1_CH8 / I2C SCL alt', flags: ['adc1', 'pwm'] },
  { gpio: 10, note: 'ADC1_CH9 / SPI CS', flags: ['adc1', 'pwm'] },
  { gpio: 11, note: 'ADC2_CH0 / SPI MOSI', flags: ['adc2', 'pwm'] },
  { gpio: 12, note: 'ADC2_CH1 / SPI SCK', flags: ['adc2', 'pwm'] },
  { gpio: 13, note: 'ADC2_CH2 / SPI MISO', flags: ['adc2', 'pwm'] },
  { gpio: 21, note: 'WS2812B RGB LED onboard!', flags: ['pwm'] },
  { gpio: 43, note: 'UART0 TX', flags: ['pwm'] },
  { gpio: 44, note: 'UART0 RX', flags: ['pwm'] },
  { gpio: 45, note: 'VDD_SPI strapping!', flags: ['strapping'] },
  { gpio: 46, note: 'Boot strapping input', flags: ['strapping', 'input-only'] },
]);

export function detectGpioDuplicates(allocations = []) {
  const byPin = new Map();
  for (const a of (Array.isArray(allocations) ? allocations : [])) {
    const key = `${a.board || 'devkit'}:${String(a.gpio)}`;
    if (!byPin.has(key)) byPin.set(key, []);
    byPin.get(key).push(a);
  }
  const duplicates = [];
  for (const [key, list] of byPin.entries()) {
    if (list.length > 1) duplicates.push({ key, board: list[0].board, gpio: list[0].gpio, entries: list });
  }
  return duplicates;
}

export function normalizeSpool(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const id = String(raw.id || '').trim();
  if (!id) return null;
  const initialGrams = Math.max(1, Number(raw.initialGrams) || 1000);
  const remainingGrams = Math.max(0, Math.min(initialGrams * 2, Number(raw.remainingGrams ?? initialGrams)));
  return {
    id,
    material: String(raw.material || 'PETG').trim().slice(0, 32) || 'PETG',
    color: String(raw.color || 'Black').trim().slice(0, 32) || 'Black',
    brand: String(raw.brand || '').trim().slice(0, 48),
    initialGrams: Math.round(initialGrams),
    remainingGrams: Math.round(remainingGrams),
    costPerKgMyr: Math.max(0, Number(raw.costPerKgMyr) || 0),
    lastDesiccantDate: String(raw.lastDesiccantDate || '').slice(0, 16),
    updatedAt: Number(raw.updatedAt) || Date.now(),
  };
}

export function toFirestoreSpool(item) {
  const n = normalizeSpool(item);
  if (!n) return {};
  return {
    material: n.material,
    color: n.color,
    brand: n.brand,
    initialGrams: n.initialGrams,
    remainingGrams: n.remainingGrams,
    costPerKgMyr: n.costPerKgMyr,
    lastDesiccantDate: n.lastDesiccantDate,
    updatedAt: n.updatedAt,
  };
}

export function computePrintCostMyr(grams, costPerKgMyr) {
  const g = Math.max(0, Number(grams) || 0);
  const c = Math.max(0, Number(costPerKgMyr) || 0);
  return Math.round(((g / 1000) * c) * 100) / 100;
}

export function computeBatteryRuntime({
  cellsSeries = 2,
  cellVoltage = 3.7,
  capacityMah = 3000,
  avgCurrentMa = 450,
  peakCurrentMa = 2200,
  buckEfficiency = 0.88,
  usableFraction = 0.8,
} = {}) {
  const packVoltage = Math.max(0.1, Number(cellsSeries) || 1) * Math.max(0.5, Number(cellVoltage) || 3.7);
  const packWh = (packVoltage * Math.max(1, Number(capacityMah) || 0)) / 1000;
  const eff = Math.max(0.1, Math.min(1, Number(buckEfficiency) || 0.88));
  const usable = Math.max(0.1, Math.min(1, Number(usableFraction) || 0.8));
  const avgA = Math.max(0.001, (Number(avgCurrentMa) || 1) / 1000);
  const peakA = Math.max(avgA, (Number(peakCurrentMa) || 0) / 1000);

  const avgPowerW = packVoltage * avgA;
  const usableWh = packWh * usable * eff;
  const runtimeHours = usableWh / avgPowerW;

  // Conservative chassis wire AWG recommendation based on peak current
  const recommendedAwg = peakA <= 1.5 ? '26 AWG'
    : peakA <= 3.5 ? '22 AWG'
      : peakA <= 7 ? '20 AWG'
        : peakA <= 12 ? '18 AWG'
          : peakA <= 20 ? '16 AWG'
            : peakA <= 30 ? '14 AWG'
              : '12 AWG';
  const fuseRatingA = Math.ceil(peakA * 1.25);

  return {
    packVoltage: Math.round(packVoltage * 100) / 100,
    packWh: Math.round(packWh * 100) / 100,
    runtimeHours: Math.round(runtimeHours * 100) / 100,
    runtimeMinutes: Math.round(runtimeHours * 60),
    recommendedAwg,
    fuseRatingA,
  };
}

const E24 = [1.0, 1.2, 1.5, 1.8, 2.2, 2.7, 3.3, 3.9, 4.7, 5.1, 5.6, 6.8, 7.5, 8.2, 9.1];
const STD_OHMS = [1e3, 1e4, 1e5].flatMap((mult) => E24.map((v) => Math.round(v * mult)));

export function findVoltageDividerPair(vin, voutTarget) {
  const vIn = Number(vin);
  const vOut = Number(voutTarget);
  if (!Number.isFinite(vIn) || !Number.isFinite(vOut) || vIn <= 0 || vOut <= 0 || vOut >= vIn) {
    return null;
  }
  let best = null;
  for (const r1 of STD_OHMS) {
    for (const r2 of STD_OHMS) {
      const actual = vIn * (r2 / (r1 + r2));
      const err = Math.abs(actual - vOut);
      if (!best || err < best.err) {
        best = { r1, r2, vout: Math.round(actual * 1000) / 1000, err };
      }
    }
  }
  return best;
}
