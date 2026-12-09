'use client';

import type { IdentityMapData } from '../lib/becoming/identity';

type Point = { x: number; y: number };

function Line({ from, to, joined }: { from: Point; to: Point; joined?: boolean }) {
  const x = to.x - from.x;
  const y = to.y - from.y;
  return <i aria-hidden className="identity-line" data-joined={joined} style={{
    left: from.x + '%', top: from.y + '%', width: Math.hypot(x, y) + '%', rotate: Math.atan2(y, x) + 'rad',
  }} />;
}

export function IdentityGraph({ map, selected, pick }: { map: IdentityMapData; selected: string; pick: (id: string) => void }) {
  const points = new Map(map.nodes.map((node, index) => {
    const angle = 2 * Math.PI * index / map.nodes.length - Math.PI / 2;
    return [node.id, { x: 50 + 42 * Math.cos(angle), y: 50 + 42 * Math.sin(angle) }];
  }));
  return <div className="identity-graph" role="group" aria-label="Visual identity map">
    <div className="identity-center">Me</div>
    {map.nodes.map(node => <Line key={node.id} from={{ x: 50, y: 50 }} to={points.get(node.id)!} />)}
    {map.connections.map(([a, b]) => <Line key={a + b} from={points.get(a)!} to={points.get(b)!} joined />)}
    {map.nodes.map((node, index) => {
      const point = points.get(node.id)!;
      return <button key={node.id} type="button" className="identity-dot" style={{ left: point.x + '%', top: point.y + '%' }}
        aria-label={'Map node ' + (index + 1) + ': ' + (node.label.trim() || 'Unnamed node')} title={node.label}
        aria-pressed={selected === node.id} onClick={() => pick(node.id)}>{index + 1}</button>;
    })}
  </div>;
}
