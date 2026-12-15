const normalizeVN = (value = '') =>
  value
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/\b(tinh|thanh pho|tp\.?|quan|q\.?|huyen|h\.?|thi xa|tx\.?|phuong|p\.?|xa|x\.?|thi tran|tt\.?)\b/g, ' ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

const MERGED_PROVINCE_ALIASES = Object.fromEntries(
  [
    ['Ha Giang', 'Tuyen Quang'],
    ['Yen Bai', 'Lao Cai'],
    ['Bac Kan', 'Thai Nguyen'],
    ['Hoa Binh', 'Phu Tho'],
    ['Vinh Phuc', 'Phu Tho'],
    ['Bac Giang', 'Bac Ninh'],
    ['Thai Binh', 'Hung Yen'],
    ['Hai Duong', 'Hai Phong'],
    ['Ha Nam', 'Ninh Binh'],
    ['Nam Dinh', 'Ninh Binh'],
    ['Quang Binh', 'Quang Tri'],
    ['Quang Nam', 'Da Nang'],
    ['Kon Tum', 'Quang Ngai'],
    ['Binh Dinh', 'Gia Lai'],
    ['Phu Yen', 'Dak Lak'],
    ['Ninh Thuan', 'Khanh Hoa'],
    ['Dak Nong', 'Lam Dong'],
    ['Binh Thuan', 'Lam Dong'],
    ['Binh Phuoc', 'Dong Nai'],
    ['Long An', 'Tay Ninh'],
    ['Binh Duong', 'Ho Chi Minh'],
    ['Ba Ria Vung Tau', 'Ho Chi Minh'],
    ['Tien Giang', 'Dong Thap'],
    ['Ben Tre', 'Vinh Long'],
    ['Tra Vinh', 'Vinh Long'],
    ['Hau Giang', 'Can Tho'],
    ['Soc Trang', 'Can Tho'],
    ['Kien Giang', 'An Giang'],
    ['Bac Lieu', 'Ca Mau']
  ].map(([formerName, currentName]) => [normalizeVN(formerName), normalizeVN(currentName)])
);

export const findBestLocationMatch = (list, candidates, getLabel, aliases = {}) => {
  const normalizedCandidates = candidates
    .map((candidate) => normalizeVN(candidate))
    .filter((candidate) => candidate && candidate.length >= 2);

  if (normalizedCandidates.length === 0 || !Array.isArray(list)) return null;

  for (const candidate of normalizedCandidates) {
    const targetName = aliases[candidate] || candidate;
    const exact = list.find((item) => normalizeVN(getLabel(item)) === targetName);
    if (exact) return exact;
  }

  for (const candidate of normalizedCandidates) {
    const targetName = aliases[candidate] || candidate;
    const partial = list.find((item) => {
      const label = normalizeVN(getLabel(item));
      return label && (label.includes(targetName) || targetName.includes(label));
    });
    if (partial) return partial;
  }

  return null;
};

export { MERGED_PROVINCE_ALIASES };
