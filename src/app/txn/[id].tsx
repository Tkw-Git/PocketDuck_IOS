import React, { useEffect, useState } from 'react';
import { Alert, Animated, Image, Modal, Platform, Pressable, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import { useSQLiteContext } from 'expo-sqlite';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { goBack } from '../../ui/nav';
import * as repo from '../../db/repo';
import { formatMoney } from '../../lib/money';
import { centsToKeypad, formatKeypad, hasOperator, keypadCents } from '../../lib/keypad';
import { normaliseDate, nowTime, shortDate, today } from '../../lib/dates';
import { merchantKey } from '../../lib/merchant';
import { Button, Icon, Label, Muted } from '../../ui/components';
import { AmountField, amountFontSize, KeypadGrid, SumPreview, useShake } from '../../ui/AmountKeypad';
import { CategoryGrid } from '../../ui/CategoryGrid';
import { DateSheet, sheetStyles } from '../../ui/DateSheet';
import { AccountSheet, TripSheet } from '../../ui/sheets';
import { bankLogo } from '../../ui/BankLogo';
import { toast } from '../../ui/toast';
import { useKeyboardHeight } from '../../ui/keyboard';
import { loadLookups, type Lookups } from '../../ui/hooks';
import { listTrips, NO_TRIP, tripWithRate, type Trip } from '../../services/trips';
import { repeatTransaction } from '../../services/recurring';
import { ruleLabel } from '../../lib/recurring';
import { currencyInfo, keypadToMinor, toRm, tripOn } from '../../lib/trips';
import { fxRateFor } from '../../services/networth';
import {
  BASE_CURRENCY, convertMinor, decimalsOf, formatCurrency, isForeign, keypadToMinorUnits, minorToFieldText, minorToKeypadText, minorToRm, normCode, rateText, transferMoney,
} from '../../lib/currency';
import { colors, radius, space, themedSheet } from '../../ui/theme';
import { cardColor } from '../../lib/banks';
import { useSaveGuard } from '../../ui/useSaveGuard';

/** A saved record's original trip-currency amount as keypad text ("3000", "350.5"); null when it was typed in RM. */
function foreignAmount(t: repo.Txn | null): { currency: string; keypad: string } | null {
  if (!t?.orig_currency || t.orig_amount == null) return null;
  return { currency: t.orig_currency, keypad: String(t.orig_amount / 10 ** currencyInfo(t.orig_currency).decimals) };
}

/** A saved record's amount in its account's own currency (Cash CNY) as keypad text; null for RM accounts. */
function ownAmount(t: repo.Txn | null): string | null {
  if (!t || !isForeign(t.currency) || t.orig_currency !== t.currency || t.orig_amount == null) return null;
  return minorToKeypadText(t.orig_amount, t.currency);
}

/** "1 CNY = RM 0.667" for a transfer between RM and another currency, "1 CNY = 21.5 JPY" between two others. */
function transferRateText(sent: number, from: string, received: number, to: string): string | null {
  if (!sent || !received) return null;
  const units = (minor: number, c: string) => minor / 10 ** decimalsOf(c);
  if (!isForeign(from)) return rateText(to, units(sent, from) / units(received, to));
  if (!isForeign(to)) return rateText(from, units(received, to) / units(sent, from));
  const r = units(received, to) / units(sent, from);
  return `1 ${from} = ${r < 0.1 ? r.toFixed(5) : r.toFixed(3)} ${to}`;
}

const TYPES: { value: repo.TxnType; label: string }[] = [
  { value: 'expense', label: 'Expense' },
  { value: 'income', label: 'Income' },
  { value: 'transfer', label: 'Transfer' },
];

export default function TxnEditor() {
  // amount/merchant/categoryId/date come prefilled from quick-add ("lunch 12.50").
  const { id, type: typeParam, accountId, amount: amountParam, merchant: merchantParam, categoryId: categoryParam, date: dateParam } = useLocalSearchParams<{
    id: string;
    type?: string;
    accountId?: string;
    amount?: string;
    merchant?: string;
    categoryId?: string;
    date?: string;
  }>();
  const isNew = id === 'new';
  const db = useSQLiteContext();
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { shake, nudge } = useShake();

  const [lk, setLk] = useState<Lookups | null>(null);
  const [type, setType] = useState<repo.TxnType>((typeParam as repo.TxnType) || 'expense');
  const [amount, setAmount] = useState(amountParam ? centsToKeypad(Number(amountParam)) : '');
  const [account, setAccount] = useState<string | null>(accountId ?? null);
  const [toAccount, setToAccount] = useState<string | null>(null);
  const [category, setCategory] = useState<string | null>(categoryParam || null);
  const [categoryTouched, setCategoryTouched] = useState(!!categoryParam);
  const [merchant, setMerchant] = useState(merchantParam ?? '');
  const [date, setDate] = useState(dateParam || today());
  const [time, setTime] = useState<string | null>(nowTime());
  const [note, setNote] = useState('');
  const [existing, setExisting] = useState<repo.Txn | null>(null);
  const [items, setItems] = useState<{ id: string; name: string; qty: number; amount: number }[]>([]);
  const [photo, setPhoto] = useState<string | null>(null); // the scanned receipt image kept with this record
  const [photoOpen, setPhotoOpen] = useState(false);
  const [memory, setMemory] = useState<Map<string, string>>(new Map());
  const [sheet, setSheet] = useState<'date' | 'account' | 'to' | 'trip' | 'options' | null>(null);
  // iOS can't present a sheet while another is still sliding away, so a sheet opened from Options waits for
  // Options to finish closing (its onDismiss). Android swaps straight away.
  const afterOptions = React.useRef<'date' | 'trip' | null>(null);
  const openFromOptions = (next: 'date' | 'trip') => {
    if (Platform.OS === 'ios') {
      afterOptions.current = next;
      setSheet(null);
    } else setSheet(next);
  };
  // Past shops matching what is typed, shown as chips while the text field is focused.
  const [suggest, setSuggest] = useState<string[]>([]);
  const [textFocus, setTextFocus] = useState(false);
  // Saving without a category: the grid turns red until one is picked.
  const [catError, setCatError] = useState(false);
  // Height of the area above the bottom panel; the category rows that fit in it (3 on most phones) follow below.
  const [topHeight, setTopHeight] = useState(0);
  // Phone keyboard is up (note field): hide our keypad and lift the bottom panel above the keyboard.
  // The app draws edge-to-edge, so Android no longer shrinks the screen for the keyboard by itself.
  const kb = useKeyboardHeight();
  const typing = kb > 0;
  // Trips: the trip this record counts toward (picked by hand, else the one its date falls in), and whether the
  // keypad is in its currency (¥) or in RM. tripPick: null = by date, a trip id, or NO_TRIP.
  const [trip, setTrip] = useState<(Trip & { rate: number | null }) | null>(null);
  const [trips, setTrips] = useState<Trip[]>([]);
  const [tripPick, setTripPick] = useState<string | null>(null);
  const [foreign, setForeign] = useState(false);
  // Repeats every month on this date's day (salary, rent). Added by itself, with Undo.
  const [repeat, setRepeat] = useState(false);
  const foreignTouched = React.useRef(false);
  // The user typed an amount (or switched RM / trip currency), so it is no longer the saved one.
  const [amountEdited, setAmountEdited] = useState(false);
  // Currencies: today's rate (RM per 1 unit) for the accounts' own currencies; null = none (offline, nothing cached).
  const [rates, setRates] = useState<Record<string, number | null>>({});
  const asked = React.useRef(new Set<string>());
  // A transfer between currencies: what arrived (typed from the money changer), or empty for today's rate.
  const [received, setReceived] = useState('');
  const saving = useSaveGuard(); // a quick double tap on Add must not add the record twice
  // Records added on this screen; after each one the form clears for the next and Add is let go again.
  const [addedCount, setAddedCount] = useState(0);
  useEffect(() => {
    if (addedCount) saving.release();
  }, [addedCount, saving]);


  useEffect(() => {
    (async () => {
      const l = await loadLookups(db);
      setLk(l);
      setTrips(await listTrips(db));
      setMemory(await repo.merchantMemory(db));
      const lastAcc = await repo.getSetting(db, 'last_account');
      if (isNew) {
        setAccount((a) => a ?? (lastAcc && l.account.get(lastAcc) && !l.account.get(lastAcc)!.archived ? lastAcc : l.accounts.find((x) => !x.archived)?.id ?? null));
        return;
      }
      const t = await repo.getTransaction(db, id);
      if (!t) return;
      setExisting(t);
      setType(t.type);
      // A record on an account held in another currency edits that currency (CNY 10), not its RM value.
      setAmount(ownAmount(t) ?? centsToKeypad(t.amount));
      if (t.type === 'transfer') {
        const toCur = normCode(t.to_account_id ? l.account.get(t.to_account_id)?.currency : null);
        if (t.to_amount != null && t.to_currency) setReceived(minorToKeypadText(t.to_amount, t.to_currency));
        else if (isForeign(t.currency) && !isForeign(toCur)) setReceived(centsToKeypad(t.amount));
      }
      setAccount(t.account_id);
      setToAccount(t.to_account_id);
      setCategory(t.category_id);
      setCategoryTouched(true);
      setMerchant(t.merchant);
      setDate(t.date);
      setTime(t.time);
      setNote(t.note ?? '');
      setTripPick(t.trip_id ?? null);
      // A saved foreign amount (¥3000) is put back on the keypad by the trip effect below, only once it knows
      // this date's trip still uses that currency. Until then the keypad holds the saved RM amount.
      if (t.receipt_id) {
        setItems(await repo.receiptItems(db, t.receipt_id));
        setPhoto((await repo.getReceipt(db, t.receipt_id))?.image_uri ?? null);
      }
    })();
  }, [db, id, isNew]);

  // Back from Add account: pick up the new account, so a transfer that needed a second one can go ahead.
  const focusedOnce = React.useRef(false);
  useFocusEffect(
    React.useCallback(() => {
      if (!focusedOnce.current) {
        focusedOnce.current = true; // the first load is done above
        return;
      }
      loadLookups(db).then((l) => {
        setLk(l);
        const open = l.accounts.filter((x) => !x.archived);
        setAccount((a) => a ?? open[0]?.id ?? null);
      });
    }, [db]),
  );

  // The trip this record counts toward: the one picked by hand, else the one the date falls in.
  // New spending on a trip starts in the trip's currency.
  // Not when an amount came in prefilled (quick add, Check bill): that amount is already in RM.
  // Income (salary) stays in RM too; the chip can still switch it.
  const autoTrip = tripOn(trips, normaliseDate(date) ?? today());
  const chosenTrip = tripPick === NO_TRIP ? null : tripPick ? trips.find((t) => t.id === tripPick) ?? null : autoTrip;
  useEffect(() => {
    let alive = true;
    tripWithRate(db, chosenTrip).then((t) => {
      if (!alive) return;
      setTrip(t);
      // Records on an account held in another currency keep its amount; the trip only tags them.
      if (foreignTouched.current || ownAmount(existing) !== null) return;
      const orig = foreignAmount(existing);
      if (orig) {
        // Editing a record saved in a trip currency: show ¥3000 only while this date's trip uses ¥ at a known rate.
        // Otherwise (trip deleted, dates moved, offline with no rate) show the saved RM amount, so Update can't
        // read ¥3000 as RM 3000.
        if (amountEdited) return;
        const same = !!t && t.currency === orig.currency && !!t.rate;
        setForeign(same);
        setAmount(same ? orig.keypad : centsToKeypad(existing!.amount));
        return;
      }
      setForeign(!!t && t.currency !== 'MYR' && !!t.rate && isNew && !amountParam && (typeParam || 'expense') === 'expense');
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed on the trip's id, not the object
  }, [db, chosenTrip?.id, existing, amountEdited, isNew, amountParam, typeParam]);

  // Past shops for the text field.
  useEffect(() => {
    if (!textFocus) return;
    let live = true;
    repo.recentMerchants(db, merchant.trim(), 5, type).then((r) => {
      if (live) setSuggest(r.map((x) => x.merchant).filter((m) => m.toLowerCase() !== merchant.trim().toLowerCase()));
    });
    return () => {
      live = false;
    };
  }, [db, merchant, textFocus, type]);

  // Accounts held in another currency (Cash CNY): the keypad is in that currency and the RM value follows today's rate.
  const accObj = account ? lk?.account.get(account) : undefined;
  const toObj = toAccount ? lk?.account.get(toAccount) : undefined;
  const accCur = normCode(accObj?.currency);
  const toCur = normCode(toObj?.currency);
  const ownForeign = isForeign(accCur);
  const crossTransfer = type === 'transfer' && !!toObj && toCur !== accCur;
  useEffect(() => {
    for (const c of [accCur, toCur]) {
      if (!isForeign(c) || asked.current.has(c)) continue;
      asked.current.add(c);
      fxRateFor(db, c)
        .then((r) => setRates((m) => ({ ...m, [c]: r })))
        .catch(() => setRates((m) => ({ ...m, [c]: null })));
    }
  }, [db, accCur, toCur]);
  const fromRate = ownForeign ? rates[accCur] ?? null : 1;
  const toRate = isForeign(toCur) ? rates[toCur] ?? null : 1;

  // The keypad is in the trip's currency only while there is a trip with a rate to turn it into RM
  // (spending and income on an RM account; an account held in another currency always uses its own).
  const inForeign = !ownForeign && foreign && (type === 'expense' || type === 'income') && !!trip && trip.currency !== 'MYR' && !!trip.rate;
  const kCur = ownForeign ? accCur : inForeign ? trip!.currency : BASE_CURRENCY;
  const kSym = ownForeign ? accCur : inForeign ? currencyInfo(trip!.currency).symbol : 'RM';
  const kDecimals = ownForeign ? decimalsOf(accCur) : inForeign ? currencyInfo(trip!.currency).decimals : 2;
  const kMax = ownForeign || inForeign ? 999_999_999 : undefined;
  // A trip (or date) change that moves the keypad between ¥ and RM converts what was typed at the trip rate, so ¥3000
  // never quietly becomes RM 3000. The ¥/RM chip is the user saying the digits are in the other currency: left as is.
  const kRate = inForeign ? trip!.rate! : 1;
  const lastK = React.useRef({ cur: kCur, rate: kRate, own: ownForeign });
  const chipFlip = React.useRef(false);
  useEffect(() => {
    const prev = lastK.current;
    lastK.current = { cur: kCur, rate: kRate, own: ownForeign };
    const byChip = chipFlip.current;
    chipFlip.current = false;
    if (prev.cur === kCur || byChip || prev.own || ownForeign || !amountEdited) return;
    const c = keypadCents(amount, 999_999_999);
    if (!c || hasOperator(amount)) return;
    const next = convertMinor(keypadToMinorUnits(c, prev.cur), prev.cur, prev.rate, kCur, kRate);
    setAmount(minorToKeypadText(next, kCur));
    toast(`Amount converted to ${kCur === BASE_CURRENCY ? 'RM' : kCur} at the trip rate`);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- runs when the keypad currency changes, not on each key
  }, [kCur, kRate, ownForeign]);
  const typedNow = keypadCents(amount, kMax);
  const sentMinor = typedNow ? keypadToMinorUnits(typedNow, kCur) : null;
  const suggested = crossTransfer && sentMinor && fromRate && toRate ? convertMinor(sentMinor, accCur, fromRate, toCur, toRate) : null;
  const receivedTyped = (() => {
    const c = keypadCents(received, 999_999_999);
    return c ? keypadToMinorUnits(c, toCur) : null;
  })();
  const receivedMinor = receivedTyped ?? suggested;
  /** Picking an account in another currency changes what the keypad's digits mean, so the saved amount no longer holds. */
  const pickAccount = (side: 'from' | 'to', id: string) => {
    const before = side === 'from' ? accCur : toCur;
    if (normCode(lk?.account.get(id)?.currency) !== before) setAmountEdited(true);
    if (side === 'from') setAccount(id);
    else setToAccount(id);
  };
  const setTyped = (v: string) => {
    setAmountEdited(true);
    setAmount(v);
  };

  // Merchant memory: suggest a category from the merchant, unless the user picked one.
  const remembered = memory.get(merchantKey(merchant));
  const rememberedOk = remembered && lk?.category.get(remembered)?.kind === type;
  // A category of the other kind (Food kept after switching to Income) is not shown in the grid, so it doesn't count.
  const pickedKind = category ? lk?.category.get(category)?.kind : undefined;
  const pickedOk = !pickedKind || pickedKind === type;
  const effectiveCategory = categoryTouched || type === 'transfer' || !rememberedOk ? (pickedOk ? category : null) : remembered!;
  // The red "pick a category" state ends as soon as there is one, however it was chosen.
  const showCatError = catError && !effectiveCategory;

  /** `then: 'split'` saves the bill, then opens Split bill for it. Returns true once saved (the screen then closes). */
  const save = saving.wrap(async (then?: 'split'): Promise<boolean> => {
    const typed = keypadCents(amount, kMax);
    // Amount left alone on a saved record (only the category or note changed): keep its saved RM amount and rate.
    // It may be the card's corrected charge, or converted at an older rate; converting ¥3000 again at today's
    // rate would quietly change it.
    const keepSaved = !!existing && !amountEdited;
    if (!keepSaved && !typed) {
      nudge();
      toast(amount && hasOperator(amount) ? 'The sum must come to more than 0' : 'Amount is required', 'error');
      return false;
    }
    if (!account) {
      toast('Choose an account', 'error');
      return false;
    }
    // New records need a category. A saved one that never had any (imported, older scans) can still be updated
    // (date, account) as it is, unless its type was changed.
    const needsCategory = !existing || existing.type !== type || !!existing.category_id;
    if (type !== 'transfer' && !effectiveCategory && needsCategory) {
      setCatError(true);
      toast('Pick a category', 'error');
      return false;
    }
    if (type === 'transfer' && (!toAccount || toAccount === account)) {
      const open = lk?.accounts.filter((a) => !a.archived).length ?? 0;
      toast(open < 2 && !existing ? 'Add a second account to transfer between' : 'Choose a different account to move money to', 'error');
      return false;
    }
    // Money fields: RM `cents` for every total, plus the account's own currency and, for transfers, what arrived.
    const minor = typed ? keypadToMinorUnits(typed, kCur) : 0;
    let cents: number;
    let money: Parameters<typeof repo.setTxnCurrency>[2];
    if (keepSaved) {
      cents = existing!.amount;
      money = {
        currency: existing!.currency,
        orig_amount: existing!.orig_amount ?? null,
        orig_currency: existing!.orig_currency ?? null,
        fx_rate: existing!.fx_rate ?? null,
        to_amount: existing!.to_amount ?? null,
        to_currency: existing!.to_currency ?? null,
      };
    } else if (type === 'transfer') {
      if (crossTransfer && !receivedMinor) {
        toast(`No ${isForeign(toCur) && !toRate ? toCur : accCur} rate right now. Type what arrived in ${toObj?.name ?? 'the other account'}.`, 'error');
        return false;
      }
      if (ownForeign && isForeign(toCur) && !fromRate) {
        toast(`No ${accCur} rate right now (offline?). Open the account to type one.`, 'error');
        return false;
      }
      const { amount: rm, ...rest } = transferMoney(minor, accCur, fromRate, crossTransfer ? receivedMinor! : minor, toCur);
      cents = rm;
      money = rest;
    } else if (ownForeign) {
      if (!fromRate) {
        toast(`No ${accCur} rate right now (offline?). Open the account to type one.`, 'error');
        return false;
      }
      cents = minorToRm(minor, accCur, fromRate);
      money = { currency: accCur, orig_amount: minor, orig_currency: accCur, fx_rate: fromRate, to_amount: null, to_currency: null };
    } else if (inForeign) {
      const cur = trip!.currency;
      const origMinor = keypadToMinor(typed!, cur);
      cents = toRm(origMinor, cur, trip!.rate!);
      money = { currency: BASE_CURRENCY, orig_amount: origMinor, orig_currency: cur, fx_rate: trip!.rate, to_amount: null, to_currency: null };
    } else {
      cents = typed!;
      // Typed in RM. A card charge corrected by hand keeps the foreign amount noted on it; a record moved off an
      // account held in another currency drops that currency.
      const wasOwn = !!existing && isForeign(existing.currency) && existing.orig_currency === existing.currency;
      money = {
        currency: BASE_CURRENCY,
        orig_amount: wasOwn ? null : existing?.orig_amount ?? null,
        orig_currency: wasOwn ? null : existing?.orig_currency ?? null,
        fx_rate: wasOwn ? null : existing?.fx_rate ?? null,
        to_amount: null,
        to_currency: null,
      };
    }
    const savedId = await repo.saveTransaction(db, {
      id: existing?.id,
      type,
      amount: cents,
      account_id: account,
      to_account_id: type === 'transfer' ? toAccount : null,
      category_id: type === 'transfer' ? null : effectiveCategory,
      date: normaliseDate(date) ?? today(),
      time,
      merchant: merchant.trim(),
      note: note.trim() || null,
      source: existing?.source,
      receipt_id: existing?.receipt_id,
    });
    // Trip pick (null = by date) + original currency. Editing in RM keeps the foreign amount already stored (card charge corrected).
    await repo.setTxnTrip(db, savedId, {
      trip_id: type === 'expense' || type === 'income' ? tripPick : null,
      orig_amount: money.orig_amount,
      orig_currency: money.orig_currency,
      fx_rate: money.fx_rate,
    });
    await repo.setTxnCurrency(db, savedId, money);
    if (repeat && !existing?.recurring_id && (type === 'expense' || type === 'income')) await repeatTransaction(db, savedId, true);
    await repo.setSetting(db, 'last_account', account);
    const what = type === 'transfer' ? 'Transfer' : lk?.category.get(effectiveCategory ?? '')?.name ?? 'Uncategorised';
    if (then === 'split') {
      router.replace({ pathname: '/split', params: { txn: savedId } });
      return true;
    }
    const shown = isForeign(money.currency) && money.orig_currency === money.currency && money.orig_amount != null ? formatCurrency(Math.abs(money.orig_amount), money.currency) : formatMoney(cents);
    toast(`${existing ? 'Updated' : 'Added'} ${shown} · ${what}${repeat && !existing?.recurring_id ? ' · repeats monthly' : ''}`);
    if (existing) {
      goBack(router);
      return true;
    }
    // A new record: stay here, cleared for the next one. Type, account(s) and date stay (a run of the same day's spending).
    setAmount('');
    setAmountEdited(false);
    setReceived('');
    setMerchant('');
    setNote('');
    setCategory(null);
    setCategoryTouched(false);
    setCatError(false);
    setRepeat(false);
    setTripPick(null);
    setTime(nowTime());
    // The guard stays on until the cleared form has rendered (effect below), so a quick double tap can't add it twice.
    setAddedCount((n) => n + 1);
    return true;
  });

  const remove = () =>
    Alert.alert('Delete transaction?', 'You can restore it from a backup.', [
      { text: 'Cancel', style: 'cancel' },
      {
        text: 'Delete',
        style: 'destructive',
        onPress: async () => {
          await repo.deleteTransaction(db, id);
          toast('Transaction deleted');
          goBack(router);
        },
      },
    ]);

  if (!lk) return null; // headerShown: false is set once in _layout; setting it here re-sent it on every key press

  // Trades and splits own these records: editing the amount here would break the holding or the debts.
  const inSplit = !!existing && (!!existing.split_id || existing.type === 'lend' || existing.type === 'settle');
  // Balance adjustments are signed corrections made from the account card: only deleting them makes sense here.
  const locked = existing?.source === 'investment' || inSplit || existing?.type === 'adjust';
  const canSplit = type === 'expense' && !locked;
  const amountColor = type === 'income' ? colors.income : type === 'transfer' ? colors.transfer : colors.expense;
  const acc = accObj;
  const to = toObj;
  const dateLabel = date === today() ? 'Today' : `${shortDate(date)}${date > today() ? ' ·future' : ''}`;
  // The category grid fills the space above the panel (less padding and the receipt photo row): bigger tiles when
  // there are few categories. Worked out on each render, so a photo that loads after the first layout is counted too.
  const gridHeight = topHeight ? topHeight - space.sm - space.lg - (photo ? 88 : 0) - (locked ? 40 : 0) : undefined;
  const showTrip = (type === 'expense' || type === 'income') && !locked && (trips.length > 0 || !!tripPick);
  const showCurrency = !!trip && trip.currency !== 'MYR' && !!trip.rate && (type === 'expense' || type === 'income') && !ownForeign;
  const showRepeat = (type === 'expense' || type === 'income') && !locked;
  const tripOn_ = !!tripPick && tripPick !== NO_TRIP;
  // A dot on the options button when something in there is set, so nothing hides unnoticed.
  const optionsSet = !!note.trim() || repeat || tripOn_ || (showCurrency && foreign) || !!existing?.recurring_id;
  // A trip picked by hand counts at any date. Say so when the date moves outside it, so the pick isn't forgotten.
  const pickDate = (d: string) => {
    setDate(d);
    const picked = tripPick && tripPick !== NO_TRIP ? trips.find((t) => t.id === tripPick) : undefined;
    const day = normaliseDate(d) ?? d;
    if (picked && (day < picked.start_date || day > picked.end_date)) toast(`Still counted in ${picked.name} (picked by hand). Change it under options.`);
  };
  // A transfer needs two open accounts. A saved one keeps its accounts even if they were archived since.
  const openAccounts = lk.accounts.filter((a) => !a.archived);
  const needMoreAccounts = !existing && openAccounts.length < 2;
  const addAccount = () => router.push({ pathname: '/account-edit', params: { id: 'new', type: 'bank' } });
  const merchantLabel = type === 'income' ? 'From' : type === 'transfer' ? 'Description' : 'Shop or what for';
  const merchantPlaceholder = type === 'income' ? 'From / what for' : type === 'transfer' ? 'Description' : 'Shop / what for';

  return (
    <View style={[st.screen, { paddingTop: insets.top }]}>
      {/* Header: back · Expense | Income | Transfer · delete */}
      <View style={st.header}>
        <Pressable accessibilityRole="button" accessibilityLabel="Back" onPress={() => goBack(router)} hitSlop={8} style={st.round}>
          <Icon name="chevron-back" size={20} color={colors.text} />
        </Pressable>
        <View style={st.tabs} accessibilityRole="tablist">
          {TYPES.map((t) => {
            const on = t.value === type;
            const c = t.value === 'income' ? colors.income : t.value === 'transfer' ? colors.transfer : colors.expense;
            return (
              <Pressable key={t.value} accessibilityRole="tab" accessibilityState={{ selected: on }} disabled={locked} onPress={() => setType(t.value)} style={[st.tab, on && st.tabOn]}>
                <Text style={[st.tabText, on && { color: c, fontWeight: '800' }]}>{t.label}</Text>
              </Pressable>
            );
          })}
        </View>
        {existing && !locked ? (
          <Pressable accessibilityRole="button" accessibilityLabel="Delete transaction" onPress={remove} hitSlop={8} style={[st.round, { backgroundColor: colors.dangerSoft }]}>
            <Icon name="trash-outline" size={18} color={colors.danger} />
          </Pressable>
        ) : (
          <View style={{ width: 36 }} />
        )}
      </View>

      {/* Top: category grid, or From/To for transfers */}
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={{ padding: space.lg, paddingTop: space.sm }}
        keyboardShouldPersistTaps="handled"
        onLayout={(e) => {
          if (typing) return; // the keyboard squeezes this area for a moment; keep the pages as they are
          setTopHeight(e.nativeEvent.layout.height);
        }}
      >
        {photo ? (
          <Pressable accessibilityRole="imagebutton" accessibilityLabel="Receipt photo. Open full screen" onPress={() => setPhotoOpen(true)} style={st.photoRow}>
            <Image source={{ uri: photo }} style={st.photo} resizeMode="cover" onError={() => setPhoto(null)} />
            <View style={{ flex: 1 }}>
              <Text style={{ color: colors.text, fontWeight: '700', fontSize: 15 }}>Receipt photo</Text>
              <Muted style={{ fontSize: 12 }}>Tap to view full screen</Muted>
            </View>
            <Icon name="expand-outline" size={20} color={colors.primary} />
          </Pressable>
        ) : null}
        {locked ? (
          <Muted style={{ marginBottom: space.md }}>
            {inSplit ? 'Part of a split bill. See More → Split & debts.' : 'Created by a trade. Edit the trade on the holding screen instead.'}
          </Muted>
        ) : null}
        {type === 'transfer' && needMoreAccounts ? (
          <View style={st.accCard}>
            <View style={[st.accIcon, { backgroundColor: colors.primarySoft }]}>
              <Icon name="swap-horizontal" size={20} color={colors.primary} />
            </View>
            <View style={{ flex: 1, gap: space.sm }}>
              <Text style={st.accName}>{openAccounts.length === 0 ? 'No accounts yet' : 'Add a second account'}</Text>
              <Muted>
                {openAccounts.length === 0
                  ? 'A transfer moves money from one of your accounts to another. Add two accounts first, such as Maybank and Cash.'
                  : `A transfer moves money from ${openAccounts[0].name} to another account. Add the other one first, such as Cash or an e-wallet.`}
              </Muted>
              <Button title="Add account" icon="add" onPress={addAccount} />
            </View>
          </View>
        ) : type === 'transfer' ? (
          <View>
            <AccountCard label="From" account={acc} onPress={() => setSheet('account')} />
            <View style={{ alignItems: 'center', marginVertical: -6, zIndex: 1 }}>
              <Pressable
                accessibilityRole="button"
                accessibilityLabel="Swap from and to"
                onPress={() => {
                  // The keypad holds what left: swapping sides between currencies changes what it means.
                  if (accCur !== toCur) {
                    setAmountEdited(true);
                    setReceived('');
                  }
                  setAccount(toAccount);
                  setToAccount(account);
                }}
                style={st.swap}
              >
                <Icon name="swap-vertical" size={18} color={colors.primary} />
              </Pressable>
            </View>
            <AccountCard label="To" account={to} onPress={() => setSheet('to')} />
            {crossTransfer && to ? (
              <View style={{ marginTop: space.md }}>
                <AmountField
                  label={`Arrived in ${to.name} (${toCur === BASE_CURRENCY ? 'RM' : toCur})`}
                  value={received}
                  onChange={(v) => {
                    setReceived(v);
                    setAmountEdited(true);
                  }}
                  prefix={toCur === BASE_CURRENCY ? 'RM' : toCur}
                  decimals={decimalsOf(toCur)}
                  max={999_999_999}
                  placeholder={suggested ? `${toCur === BASE_CURRENCY ? 'RM' : toCur} ${minorToFieldText(suggested, toCur)} at today’s rate` : 'What arrived'}
                  style={{ marginBottom: space.xs }}
                />
                <Muted>
                  {sentMinor && receivedMinor
                    ? `${transferRateText(sentMinor, accCur, receivedMinor, toCur)}${receivedTyped ? ' (your rate)' : ' today'}. Type what the money changer gave you if it differs.`
                    : `Money changes from ${accCur} to ${toCur}. Type the amount that left, then what arrived.`}
                </Muted>
              </View>
            ) : null}
            <Muted style={{ marginTop: space.md }}>Transfers move money between your own accounts. They are not counted as spending.</Muted>
          </View>
        ) : (
          <>
            <CategoryGrid
              categories={lk.categories}
              kind={type === 'income' ? 'income' : 'expense'}
              value={effectiveCategory}
              height={gridHeight}
              error={showCatError}
              onChange={(c) => {
                setCategory(c);
                setCategoryTouched(true);
                if (c) setCatError(false);
              }}
              onNew={() => router.push('/categories')}
            />
          </>
        )}

        {items.length ? (
          <View style={st.items}>
            <Label>Receipt items</Label>
            {items.map((i) => (
              <View key={i.id} style={{ flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 4 }}>
                <Text style={{ color: colors.text, flex: 1 }}>{i.qty > 1 ? `${i.qty} × ` : ''}{i.name}</Text>
                <Text style={{ color: colors.text }}>{formatMoney(i.amount)}</Text>
              </View>
            ))}
          </View>
        ) : null}
      </ScrollView>

      <Modal visible={photoOpen && !!photo} transparent animationType="fade" onRequestClose={() => setPhotoOpen(false)}>
        <Pressable accessibilityRole="button" accessibilityLabel="Close receipt photo" onPress={() => setPhotoOpen(false)} style={st.viewer}>
          {photo ? <Image source={{ uri: photo }} style={{ width: '100%', height: '100%' }} resizeMode="contain" /> : null}
          <View style={[st.viewerClose, { top: insets.top + space.md }]}>
            <Icon name="close" size={22} color="#fff" />
          </View>
        </Pressable>
      </Modal>

      {/* Bottom panel: chips, amount, note, keypad, buttons */}
      <View style={[st.panel, { paddingBottom: Math.max(typing && !sheet ? kb + space.md : 0, insets.bottom, space.md) }]}>
        {textFocus && suggest.length ? (
          <ScrollView horizontal showsHorizontalScrollIndicator={false} keyboardShouldPersistTaps="always" contentContainerStyle={{ gap: 6 }}>
            {suggest.map((m) => (
              <Pressable key={m} accessibilityRole="button" accessibilityLabel={`Use ${m}`} onPress={() => setMerchant(m)} style={st.chip}>
                <Text style={st.chipText} numberOfLines={1}>{m}</Text>
              </Pressable>
            ))}
          </ScrollView>
        ) : null}

        {/* One row: account · what for + amount · options */}
        <View style={st.inputRow}>
          {type !== 'transfer' ? (
            <Pressable accessibilityRole="button" accessibilityLabel={`Account ${acc?.name ?? 'none'}. Change`} onPress={() => setSheet('account')} hitSlop={4} style={st.accBtn}>
              {bankLogo(acc, 24) ?? <Icon name={acc?.icon || 'wallet-outline'} size={20} color={acc ? cardColor(acc) : colors.sub} />}
            </Pressable>
          ) : null}
          <View style={st.inputBox}>
            <TextInput
              value={merchant}
              onChangeText={setMerchant}
              onFocus={() => setTextFocus(true)}
              onBlur={() => setTextFocus(false)}
              placeholder={merchantPlaceholder}
              placeholderTextColor={colors.faint}
              accessibilityLabel={merchantLabel}
              style={st.inputText}
              returnKeyType="done"
              editable={!locked}
            />
            <Animated.View style={{ transform: [{ translateX: shake }], flexShrink: 0 }}>
              <Text
                style={[st.amount, { color: amount ? amountColor : colors.faint, fontSize: amountFontSize(`${kSym} ${formatKeypad(amount)}`, 22) }]}
                numberOfLines={1}
                ellipsizeMode="head"
                maxFontSizeMultiplier={1}
                accessibilityLabel={`Amount ${kCur === BASE_CURRENCY ? 'RM' : kCur} ${formatKeypad(amount)}`}
              >
                {kSym} {formatKeypad(amount)}
              </Text>
            </Animated.View>
          </View>
          <Pressable accessibilityRole="button" accessibilityLabel={`More options${optionsSet ? ', some set' : ''}`} onPress={() => setSheet('options')} hitSlop={4} style={st.accBtn}>
            <Icon name="settings-outline" size={20} color={optionsSet ? colors.primary : colors.sub} />
            {optionsSet ? <View style={st.badge} /> : null}
          </Pressable>
        </View>

        <SumPreview value={amount} prefix={kSym} decimals={kDecimals} />
        {inForeign && keypadCents(amount, 999_999_999) ? (
          <Text style={st.approx} accessibilityLiveRegion="polite">
            ≈ {formatMoney(toRm(keypadToMinor(keypadCents(amount, 999_999_999)!, trip!.currency), trip!.currency, trip!.rate!))}
          </Text>
        ) : null}
        {ownForeign && type !== 'transfer' ? (
          <Text style={st.approx} accessibilityLiveRegion="polite">
            {rates[accCur] === undefined
              ? `Getting today’s ${accCur} rate…`
              : !fromRate
                ? `No ${accCur} rate right now (offline?). Open the account to type one.`
                : `${sentMinor ? `≈ ${formatMoney(minorToRm(sentMinor, accCur, fromRate))} · ` : ''}${rateText(accCur, fromRate)}`}
          </Text>
        ) : null}

        {!typing && !locked ? (
          <KeypadGrid
            value={amount}
            onChange={setTyped}
            decimals={kDecimals}
            max={kMax}
            dateLabel={dateLabel}
            onDatePress={() => setSheet('date')}
            onReject={nudge}
          />
        ) : null}

        {!typing ? (
          <View style={st.buttons}>
            {existing ? (
              <Btn primary icon="checkmark" title="Update" onPress={() => save()} disabled={locked} />
            ) : (
              <Btn primary icon="checkmark" title="Add" onPress={() => save()} />
            )}
          </View>
        ) : null}
      </View>

      <Modal
        visible={sheet === 'options'}
        animationType="slide"
        transparent
        onRequestClose={() => setSheet(null)}
        onDismiss={() => {
          const next = afterOptions.current;
          afterOptions.current = null;
          if (next) setSheet(next);
        }}
      >
        <Pressable style={sheetStyles.backdrop} onPress={() => setSheet(null)} accessibilityLabel="Close options" />
        <View style={[sheetStyles.sheet, { paddingBottom: Math.max(kb, insets.bottom) + space.xl }]}>
          <View style={sheetStyles.handle} />
          <Text style={st.optTitle}>Options</Text>
          <View style={st.noteBox}>
            <Icon name="document-text-outline" size={18} color={note ? colors.primary : colors.faint} />
            <TextInput
              value={note}
              onChangeText={setNote}
              placeholder="Add a note"
              placeholderTextColor={colors.faint}
              accessibilityLabel="Note"
              style={st.inputText}
              returnKeyType="done"
              editable={!locked}
            />
            {note && !locked ? (
              <Pressable accessibilityRole="button" accessibilityLabel="Clear note" onPress={() => setNote('')} hitSlop={8}>
                <Icon name="close-circle" size={16} color={colors.faint} />
              </Pressable>
            ) : null}
          </View>
          <OptRow icon="time-outline" title="Date & time" value={`${dateLabel}${time ? ` · ${time}` : ''}`} onPress={() => openFromOptions('date')} />
          {showTrip ? (
            <OptRow icon="airplane-outline" title="Trip" value={tripPick === NO_TRIP ? 'Not on a trip' : chosenTrip ? `${chosenTrip.name}${tripPick ? '' : ' (by date)'}` : 'None'} on={tripOn_} onPress={() => openFromOptions('trip')} />
          ) : null}
          {showCurrency ? (
            <OptRow
              icon="swap-horizontal"
              title={`Type in ${trip!.currency}`}
              value={foreign ? trip!.currency : 'RM'}
              on={foreign}
              toggle
              onPress={() => {
                foreignTouched.current = true;
                chipFlip.current = true;
                setForeign((f) => !f);
                setAmount('');
                setAmountEdited(true);
              }}
            />
          ) : null}
          {showRepeat ? (
            existing?.recurring_id ? (
              <OptRow icon="repeat" title="Repeats monthly" value="Manage" on onPress={() => (setSheet(null), router.push('/recurring'))} />
            ) : (
              <OptRow
                icon="repeat"
                title="Repeat every month"
                value={repeat ? ruleLabel(Number((normaliseDate(date) ?? today()).slice(8, 10))) : 'Off'}
                on={repeat}
                toggle
                onPress={() => setRepeat((v) => !v)}
              />
            )
          ) : null}
          {canSplit ? <OptRow icon="people-outline" title="Split this bill" value="Save & split" onPress={() => (setSheet(null), save('split'))} /> : null}
        </View>
      </Modal>

      <DateSheet visible={sheet === 'date'} date={date} time={time} onPickDate={pickDate} onChangeTime={setTime} onClose={() => setSheet(null)} />
      <AccountSheet visible={sheet === 'account'} title={type === 'transfer' ? 'From account' : 'Account'} accounts={lk.accounts} value={account} onPick={(v) => pickAccount('from', v)} onClose={() => setSheet(null)} onAdd={addAccount} />
      <AccountSheet visible={sheet === 'to'} title="To account" accounts={lk.accounts} value={toAccount} exclude={account} onPick={(v) => pickAccount('to', v)} onClose={() => setSheet(null)} onAdd={addAccount} />
      <TripSheet visible={sheet === 'trip'} trips={trips} value={tripPick} auto={autoTrip?.name ?? null} noTrip={NO_TRIP} onPick={setTripPick} onClose={() => setSheet(null)} />
    </View>
  );
}

function AccountCard({ label, account, onPress }: { label: string; account?: repo.Account; onPress: () => void }) {
  return (
    <Pressable accessibilityRole="button" accessibilityLabel={`${label} ${account?.name ?? 'choose account'}`} onPress={onPress} style={st.accCard}>
      <View style={[st.accIcon, { backgroundColor: (account ? cardColor(account) : colors.primary) + '1F' }]}>
        {bankLogo(account, 26) ?? <Icon name={account?.icon || 'wallet-outline'} size={20} color={account ? cardColor(account) : colors.primary} />}
      </View>
      <View style={{ flex: 1 }}>
        <Text style={st.accLabel}>{label}</Text>
        <Text style={[st.accName, !account && { color: colors.faint }]}>{account?.name ?? 'Choose account'}</Text>
      </View>
      <Icon name="chevron-down" size={16} color={colors.faint} />
    </Pressable>
  );
}

function OptRow({ icon, title, value, on, toggle, onPress }: { icon: string; title: string; value?: string; on?: boolean; toggle?: boolean; onPress: () => void }) {
  return (
    <Pressable
      accessibilityRole={toggle ? 'switch' : 'button'}
      accessibilityState={toggle ? { checked: !!on } : undefined}
      accessibilityLabel={`${title}${value ? `: ${value}` : ''}`}
      onPress={onPress}
      style={({ pressed }) => [st.optRow, pressed && { backgroundColor: colors.pressed }]}
    >
      <View style={[st.optIcon, on && { backgroundColor: colors.primarySoft }]}>
        <Icon name={icon} size={18} color={on ? colors.primary : colors.sub} />
      </View>
      <Text style={st.optText}>{title}</Text>
      {value ? <Text style={[st.optValue, on && { color: colors.primary }]} numberOfLines={1}>{value}</Text> : null}
      {toggle ? null : <Icon name="chevron-forward" size={16} color={colors.faint} />}
    </Pressable>
  );
}

function Btn({ title, icon, onPress, primary, disabled }: { title: string; icon: string; onPress: () => void; primary?: boolean; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      disabled={disabled}
      style={({ pressed }) => [st.btn, primary ? { backgroundColor: colors.primary } : { backgroundColor: colors.primarySoft }, { opacity: disabled ? 0.45 : pressed ? 0.85 : 1 }]}
    >
      <Icon name={icon} size={18} color={primary ? '#fff' : colors.primary} />
      <Text style={[st.btnText, { color: primary ? '#fff' : colors.primary }]}>{title}</Text>
    </Pressable>
  );
}

const st = themedSheet(() =>
  StyleSheet.create({
  screen: { flex: 1, backgroundColor: colors.bg },
  header: { flexDirection: 'row', alignItems: 'center', gap: space.sm, paddingHorizontal: space.lg, paddingVertical: space.sm },
  round: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card },
  tabs: { flex: 1, flexDirection: 'row', backgroundColor: colors.segment, borderRadius: radius.md, padding: 3 },
  tab: { flex: 1, paddingVertical: 7, alignItems: 'center', borderRadius: radius.sm },
  tabOn: { backgroundColor: colors.card },
  tabText: { fontSize: 13, fontWeight: '600', color: colors.sub },
  swap: { width: 36, height: 36, borderRadius: 18, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.card, borderWidth: 1, borderColor: colors.line },
  accCard: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg, borderWidth: StyleSheet.hairlineWidth, borderColor: colors.line },
  accIcon: { width: 40, height: 40, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  accLabel: { fontSize: 12, color: colors.sub, fontWeight: '600' },
  accName: { fontSize: 17, color: colors.text, fontWeight: '700' },
  items: { marginTop: space.lg, backgroundColor: colors.card, borderRadius: radius.lg, padding: space.lg },
  photoRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, backgroundColor: colors.card, borderRadius: radius.lg, padding: space.sm, marginBottom: space.md },
  photo: { width: 56, height: 72, borderRadius: radius.sm, backgroundColor: colors.line },
  viewer: { flex: 1, backgroundColor: 'rgba(0,0,0,0.92)', justifyContent: 'center', alignItems: 'center', padding: space.md },
  viewerClose: { position: 'absolute', right: space.md, width: 40, height: 40, borderRadius: 20, backgroundColor: 'rgba(255,255,255,0.15)', alignItems: 'center', justifyContent: 'center' },
  panel: {
    backgroundColor: colors.card,
    borderTopLeftRadius: radius.lg + 6,
    borderTopRightRadius: radius.lg + 6,
    paddingHorizontal: space.lg,
    paddingTop: space.md,
    gap: space.sm,
    elevation: 10,
    shadowColor: '#000',
    shadowOpacity: 0.08,
    shadowRadius: 10,
    shadowOffset: { width: 0, height: -2 },
  },
  chip: { flexDirection: 'row', alignItems: 'center', gap: 6, paddingHorizontal: 10, paddingVertical: 6, borderRadius: 999, borderWidth: 1, borderColor: colors.line, maxWidth: 180 },
  chipText: { fontSize: 13, fontWeight: '600', color: colors.text, flexShrink: 1 },
  amount: { fontSize: 22, fontWeight: '800', fontVariant: ['tabular-nums'] },
  inputRow: { flexDirection: 'row', alignItems: 'center', gap: space.sm },
  accBtn: { width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.segment },
  badge: { position: 'absolute', top: 8, right: 9, width: 8, height: 8, borderRadius: 4, backgroundColor: colors.primary, borderWidth: 1.5, borderColor: colors.segment },
  inputBox: { flex: 1, flexDirection: 'row', alignItems: 'center', gap: 8, height: 48, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, backgroundColor: colors.bg },
  inputText: { flex: 1, minWidth: 0, fontSize: 14, color: colors.text, paddingVertical: 6 },
  optTitle: { fontSize: 18, fontWeight: '800', color: colors.text, marginBottom: space.md },
  noteBox: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingHorizontal: 12, borderRadius: radius.md, borderWidth: 1, borderColor: colors.line, marginBottom: space.sm },
  optRow: { flexDirection: 'row', alignItems: 'center', gap: space.md, paddingVertical: 10, paddingHorizontal: space.xs, borderRadius: radius.md },
  optIcon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.segment },
  optText: { flex: 1, fontSize: 15, fontWeight: '600', color: colors.text },
  optValue: { fontSize: 13, fontWeight: '600', color: colors.sub, maxWidth: '45%' },
  approx: { fontSize: 14, color: colors.sub, fontVariant: ['tabular-nums'], marginTop: -4, marginBottom: 4 },
  buttons: { flexDirection: 'row', gap: space.sm, marginTop: 4 },
  btn: { flex: 1, flexDirection: 'row', gap: 8, alignItems: 'center', justifyContent: 'center', paddingVertical: 14, borderRadius: radius.md },
  btnText: { fontSize: 15, fontWeight: '700' },
  }),
);
