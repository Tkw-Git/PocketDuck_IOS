import React from 'react';
import { Text, View } from 'react-native';
import { Image } from 'expo-image';
import type { Account } from '../db/repo';
import { MaterialCommunityIcons } from '@expo/vector-icons';
import { cardColor, providerFor, readableOn, type Provider } from '../lib/banks';

// Logo files in assets/banks. Add a new one by dropping the file in and adding one line here (key from lib/banks.ts).
// Bank Islam's own site supplies its icon. Maybank, CIMB, Public Bank, Hong Leong and RHB come from CompaniesLogo's
// Malaysia directory. The rest are each provider's Google Play app icon (256px).
const LOGOS: Record<string, number> = {
  // E-wallets
  tng: require('../../assets/banks/tng.jpg'),
  grabpay: require('../../assets/banks/grabpay.png'),
  shopeepay: require('../../assets/banks/shopeepay.png'),
  bigpay: require('../../assets/banks/bigpay.png'),
  boost: require('../../assets/banks/boost.png'),
  // Banks
  maybank: require('../../assets/banks/maybank.png'),
  cimb: require('../../assets/banks/cimb.png'),
  publicbank: require('../../assets/banks/public-bank.png'),
  hongleong: require('../../assets/banks/hong-leong.png'),
  rhb: require('../../assets/banks/rhb.png'),
  bankislam: require('../../assets/banks/bank-islam.png'),
  ryt: require('../../assets/banks/ryt.jpg'),
  boostbank: require('../../assets/banks/boost-bank.png'),
  ambank: require('../../assets/banks/ambank.png'),
  bankrakyat: require('../../assets/banks/bank-rakyat.png'),
  bsn: require('../../assets/banks/bsn.png'),
  affin: require('../../assets/banks/affin.jpg'),
  alliance: require('../../assets/banks/alliance.jpg'),
  ocbc: require('../../assets/banks/ocbc.png'),
  hsbc: require('../../assets/banks/hsbc.png'),
  uob: require('../../assets/banks/uob.png'),
  scb: require('../../assets/banks/standard-chartered.png'),
  muamalat: require('../../assets/banks/muamalat.jpg'),
  agrobank: require('../../assets/banks/agrobank.png'),
  mbsb: require('../../assets/banks/mbsb.png'),
  gxbank: require('../../assets/banks/gxbank.png'),
  aeonbank: require('../../assets/banks/aeon-bank.png'),
  // Investments
  asnb: require('../../assets/banks/asnb.png'),
  epf: require('../../assets/banks/epf.png'),
  moomoo: require('../../assets/banks/moomoo.png'),
  rakuten: require('../../assets/banks/rakuten-trade.png'),
  stashaway: require('../../assets/banks/stashaway.jpg'),
  versa: require('../../assets/banks/versa.png'),
};

type BankAccount = Pick<Account, 'name' | 'type'> & { provider?: string | null; logo_uri?: string | null };

export function logoSource(p: Provider | null): number | null {
  return p ? LOGOS[p.key] ?? null : null;
}

/** Small logo image for rows and chips, or null when there is no logo file (callers fall back to their icon). */
export function bankLogo(account?: BankAccount, size = 24) {
  if (!account || account.type === 'cash') return null;
  if (account.logo_uri) return <Image accessible={false} source={{ uri: account.logo_uri }} contentFit="cover" style={{ width: size, height: size, borderRadius: 3 }} />;
  const src = logoSource(providerFor(account));
  if (!src) return null;
  return (
    <Image
      accessible={false}
      source={src}
      contentFit="contain"
      recyclingKey={String(src)}
      style={{ width: size, height: size, borderRadius: 3, backgroundColor: '#fff' }}
    />
  );
}

/**
 * Rounded badge: the custom icon, the logo file, or the brand colour with a short mark.
 * `provider` can be passed directly (scan screen); otherwise it is found from the account.
 */
export function ProviderBadge({ account, provider, size = 44 }: { account?: BankAccount | null; provider?: Provider | null; size?: number }) {
  const p = provider !== undefined ? provider : providerFor(account ?? null);
  const r = Math.round(size * 0.28);
  const uri = account?.logo_uri;
  const src = logoSource(p);
  if (uri || src) {
    return (
      <View style={{ width: size, height: size, borderRadius: r, backgroundColor: '#fff', overflow: 'hidden', alignItems: 'center', justifyContent: 'center' }}>
        <Image accessible={false} source={uri ? { uri } : src!} contentFit={uri ? 'cover' : 'contain'} style={{ width: uri ? size : size * 0.82, height: uri ? size : size * 0.82 }} />
      </View>
    );
  }
  if (!p && account?.type !== 'cash') {
    // No logo and no known brand: a piggy bank (bank / other) or a wallet (e-wallet), never a "?".
    const glyph = account?.type === 'ewallet' ? 'wallet' : 'piggy-bank';
    return (
      <View style={{ width: size, height: size, borderRadius: r, backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center' }}>
        <MaterialCommunityIcons name={glyph} size={Math.round(size * 0.62)} color={tint(account)} />
      </View>
    );
  }
  const bg = p ? p.color : '#6B756F';
  const fg = p ? p.textColor : '#FFFFFF';
  const label = p ? p.short : 'RM';
  return (
    <View style={{ width: size, height: size, borderRadius: r, backgroundColor: bg, alignItems: 'center', justifyContent: 'center' }}>
      <Text style={{ color: fg, fontWeight: '800', fontSize: Math.max(10, size * (label.length > 3 ? 0.24 : 0.3)) }} numberOfLines={1}>
        {label}
      </Text>
    </View>
  );
}

/** Icon colour on the white badge: the card colour, unless it is too light to see on white. */
function tint(account?: BankAccount | null): string {
  if (!account) return '#6B756F';
  const c = cardColor(account);
  return readableOn(c) === '#FFFFFF' ? c : '#3A3A3A';
}
