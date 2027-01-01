// 回数の上限を数える「1つの回線」の単位。
// IPv6 は1つの契約に番号が大量に割り当てられ、下の桁を変えるだけで別の番号になる。家庭の契約でよくある大きさ（/56）でまとめる。
const GROUP_HEX_DIGITS = 56 / 4;

function expandIpv6(address) {
  const [head, tail] = address.split('::');
  const left = head ? head.split(':') : [];
  if (tail === undefined) return left;
  const right = tail ? tail.split(':') : [];
  return [...left, ...Array(Math.max(0, 8 - left.length - right.length)).fill('0'), ...right];
}

export function groupByLine(address) {
  if (!address.includes(':')) return address;
  const mappedIpv4 = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/i.exec(address);
  if (mappedIpv4) return mappedIpv4[1];
  return expandIpv6(address).map((part) => part.toLowerCase().padStart(4, '0')).join('').slice(0, GROUP_HEX_DIGITS);
}
