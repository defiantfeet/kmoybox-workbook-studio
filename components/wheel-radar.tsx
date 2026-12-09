'use client';

import type { CSSProperties } from 'react';
import type { Domain } from '../lib/becoming/wheel';

function coordinates(index: number, count: number, radius: number) {
  const angle = 2 * Math.PI * index / count - Math.PI / 2;
  return [50 + radius * Math.cos(angle), 50 + radius * Math.sin(angle)];
}

export function WheelRadar({ domains, highlighted }: { domains: Domain[]; highlighted: string }) {
  const polygon = domains.map((domain, index) => coordinates(index, domains.length, (domain.rating ?? 0) * 3.9)
    .map(value => value.toFixed(2) + '%').join(' ')).join(',');
  return <div className="wheel-radar" role="group" aria-label="Radar chart axes">
    <div className="wheel-rings" aria-hidden />
    <div className="wheel-shape" style={{ clipPath: domains.length >= 3 ? 'polygon(' + polygon + ')' : 'none' }}
      data-filled={domains.length >= 3 && domains.some(domain => domain.rating !== null)} aria-hidden />
    {domains.map((domain, index) => {
      const [x, y] = coordinates(index, domains.length, 46);
      const [dx, dy] = coordinates(index, domains.length, (domain.rating ?? 0) * 3.9);
      const style = { left: x + '%', top: y + '%', '--wheel-angle': 360 * index / domains.length + 'deg' } as CSSProperties;
      return <div key={domain.id}>
        <i className="wheel-spoke" style={style} aria-hidden />
        {domain.rating !== null && <i className="wheel-point" style={{ left: dx + '%', top: dy + '%' }} aria-hidden />}
        <button type="button" className="wheel-axis" data-active={highlighted === domain.id} style={style}
          aria-label={(index + 1) + '. Edit rating for ' + (domain.label || 'new domain')} onClick={() => document.getElementById('rating-' + domain.id)?.focus()}>{index + 1}</button>
      </div>;
    })}
  </div>;
}
