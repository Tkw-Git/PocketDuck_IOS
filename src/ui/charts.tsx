import React from 'react';
import { Text, View } from 'react-native';
import Svg, { Circle, G, Line, Path, Polyline } from 'react-native-svg';
import { colors } from './theme';

export interface Slice {
  key: string;
  value: number;
  color: string;
  label: string;
}

/** Donut with a 2px gap between slices. */
export function Donut({ data, size = 150, thickness = 22, center }: { data: Slice[]; size?: number; thickness?: number; center?: React.ReactNode }) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0);
  const r = (size - thickness) / 2;
  const c = 2 * Math.PI * r;
  let offset = 0;
  return (
    <View style={{ width: size, height: size, alignItems: 'center', justifyContent: 'center' }}>
      <Svg width={size} height={size} style={{ position: 'absolute' }}>
        <G transform={`rotate(-90 ${size / 2} ${size / 2})`}>
          <Circle cx={size / 2} cy={size / 2} r={r} stroke={colors.line} strokeWidth={thickness} fill="none" />
          {total > 0 &&
            data
              .filter((d) => d.value > 0)
              .map((d) => {
                const len = (d.value / total) * c;
                const gap = data.length > 1 ? Math.min(2, len / 2) : 0;
                const el = (
                  <Circle
                    key={d.key}
                    cx={size / 2}
                    cy={size / 2}
                    r={r}
                    stroke={d.color}
                    strokeWidth={thickness}
                    fill="none"
                    strokeDasharray={`${Math.max(0, len - gap)} ${c}`}
                    strokeDashoffset={-offset}
                  />
                );
                offset += len;
                return el;
              })}
        </G>
      </Svg>
      {center}
    </View>
  );
}

export function Legend({ data, format }: { data: Slice[]; format: (v: number) => string }) {
  const total = data.reduce((s, d) => s + Math.max(0, d.value), 0) || 1;
  return (
    <View style={{ gap: 8 }}>
      {data.map((d) => (
        <View key={d.key} style={{ flexDirection: 'row', alignItems: 'center', gap: 8 }}>
          <View style={{ width: 10, height: 10, borderRadius: 5, backgroundColor: d.color }} />
          <View style={{ flex: 1, minWidth: 0 }}>
            <Text style={{ color: colors.text, fontSize: 13 }} numberOfLines={1}>
              {d.label}
            </Text>
            <Text style={{ color: colors.sub, fontSize: 12, fontVariant: ['tabular-nums'] }}>
              {format(d.value)} · {Math.round((d.value / total) * 100)}%
            </Text>
          </View>
        </View>
      ))}
    </View>
  );
}

/** Line chart with a soft area fill, start/end labels, and min/max gridlines. */
export function LineChart({
  values,
  width,
  height = 140,
  color = colors.primary,
  labels,
  format,
}: {
  values: number[];
  width: number;
  height?: number;
  color?: string;
  labels?: [string, string];
  format?: (v: number) => string;
}) {
  if (values.length < 2 || width <= 0) return null;
  const pad = 6;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || Math.abs(max) || 1;
  const x = (i: number) => pad + (i / (values.length - 1)) * (width - pad * 2);
  const y = (v: number) => pad + (1 - (v - min) / span) * (height - pad * 2);
  const pts = values.map((v, i) => `${x(i)},${y(v)}`).join(' ');
  const area = `M${x(0)},${height} L${values.map((v, i) => `${x(i)},${y(v)}`).join(' L')} L${x(values.length - 1)},${height} Z`;
  return (
    <View>
      <Svg width={width} height={height}>
        <Line x1={0} x2={width} y1={y(max)} y2={y(max)} stroke={colors.line} strokeDasharray="3 4" />
        <Line x1={0} x2={width} y1={y(min)} y2={y(min)} stroke={colors.line} strokeDasharray="3 4" />
        <Path d={area} fill={color} opacity={0.1} />
        <Polyline points={pts} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        <Circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={4} fill={color} stroke="#fff" strokeWidth={2} />
      </Svg>
      {format ? (
        <View style={{ position: 'absolute', right: 0, top: 0 }}>
          <Text style={{ fontSize: 10, color: colors.faint }}>{format(max)}</Text>
        </View>
      ) : null}
      {labels ? (
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ fontSize: 11, color: colors.faint }}>{labels[0]}</Text>
          {format ? <Text style={{ fontSize: 11, color: colors.faint }}>low {format(min)}</Text> : null}
          <Text style={{ fontSize: 11, color: colors.faint }}>{labels[1]}</Text>
        </View>
      ) : null}
    </View>
  );
}

export function Sparkline({ values, width = 64, height = 24 }: { values: number[]; width?: number; height?: number }) {
  if (values.length < 2) return <View style={{ width, height }} />;
  const min = Math.min(...values);
  const max = Math.max(...values);
  const span = max - min || 1;
  const pts = values.map((v, i) => `${(i / (values.length - 1)) * width},${2 + (1 - (v - min) / span) * (height - 4)}`).join(' ');
  const up = values[values.length - 1] >= values[0];
  return (
    <Svg width={width} height={height}>
      <Polyline points={pts} fill="none" stroke={up ? colors.income : colors.expense} strokeWidth={1.5} />
    </Svg>
  );
}

/** Budget pace bar: fill = share spent, tick = share of month elapsed. */
export function PaceBar({ ratio, expected, color }: { ratio: number; expected: number; color: string }) {
  const fill = Math.min(1, Math.max(0, Number.isFinite(ratio) ? ratio : 1));
  return (
    <View style={{ height: 8, borderRadius: 4, backgroundColor: colors.line, overflow: 'visible', marginVertical: 6 }}>
      <View style={{ width: `${fill * 100}%`, height: 8, borderRadius: 4, backgroundColor: color }} />
      <View style={{ position: 'absolute', left: `${Math.min(1, expected) * 100}%`, top: -3, width: 2, height: 14, backgroundColor: colors.text, opacity: 0.5 }} />
    </View>
  );
}
