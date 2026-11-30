import {
  ArrowDownLeft,
  Split,
  ArrowLeftRight,
  ArrowUpRight,
  Banknote,
  Gift,
  Landmark,
  Boxes,
  Wallet,
  Coins,
  ReceiptText,
  Utensils,
  Fuel,
  IceCreamBowl,
  Repeat2,
  Percent,
  BriefcaseBusiness,
  Shapes,
  ShoppingBasket,
  HeartPulse,
  GraduationCap,
  CarFront,
  type LucideIcon,
} from "lucide-react";
import { type ReactNode } from "react";
import { inr } from "../../lib/format";
import type { Account, AccountKind, Category, Person, TxType } from "../../types";
import { accountDarkIconSource, accountIconSource } from "../../lib/account-icons";
import { categoryIconSource } from "../../lib/category-icons";
import { personAvatarSource } from "../../lib/person-avatars";
import { cn } from "../../utils/cn";

export type Tone = "teal" | "jade" | "violet" | "amber" | "blue" | "red" | "sand";
const tones: Record<Tone, string> = {
  teal: "bg-teal-3 text-teal-12 border-teal-6",
  jade: "bg-jade-3 text-jade-12 border-jade-6",
  violet: "bg-violet-3 text-violet-12 border-violet-6",
  amber: "bg-amber-3 text-amber-12 border-amber-7",
  blue: "bg-blue-3 text-blue-12 border-blue-6",
  red: "bg-red-3 text-red-12 border-red-6",
  sand: "bg-sand-3 text-sand-11 border-sand-6",
};

export function Badge({
  tone = "sand",
  icon: Icon,
  children,
  className,
}: {
  tone?: Tone;
  icon?: LucideIcon;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium leading-4 whitespace-nowrap",
        tones[tone],
        className,
      )}
    >
      {Icon && <Icon className="size-3" aria-hidden />}
      {children}
    </span>
  );
}

export const typeMeta: Record<
  TxType,
  { label: string; tone: Tone; icon: LucideIcon; text: string; soft: string; solid: string }
> = {
  split: {
    label: "Split",
    tone: "teal",
    icon: Split,
    text: "text-sand-12",
    soft: "bg-teal-3",
    solid: "bg-teal-9",
  },
  expense: {
    label: "Expense",
    tone: "red",
    icon: ArrowUpRight,
    text: "text-red-11",
    soft: "bg-red-3",
    solid: "bg-red-9",
  },
  income: {
    label: "Income",
    tone: "jade",
    icon: ArrowDownLeft,
    text: "text-jade-11",
    soft: "bg-jade-3",
    solid: "bg-jade-9",
  },
  transfer: {
    label: "Transfer",
    tone: "sand",
    icon: ArrowLeftRight,
    text: "text-sand-12",
    soft: "bg-sand-3",
    solid: "bg-sand-9",
  },
};

export function TypeBadge({ type }: { type: TxType }) {
  const m = typeMeta[type];
  return (
    <Badge tone={m.tone} icon={m.icon} className={type === "expense" ? "text-red-11" : undefined}>
      {m.label}
    </Badge>
  );
}

/** Rounded transaction marker shared by compact lists and the Ledger. */
export function TransactionTypeIcon({ type }: { type: TxType }) {
  const meta = typeMeta[type];
  const Icon = meta.icon;
  return (
    <span
      title={meta.label}
      className={cn(
        "inline-flex size-8 shrink-0 items-center justify-center rounded-full",
        meta.soft,
        meta.text,
      )}
    >
      <Icon className="size-4" aria-hidden />
      <span className="sr-only">{meta.label}</span>
    </span>
  );
}

/** Colour-coded amount; only income carries a positive sign. */
export function Money({ type, value, className }: { type: TxType; value: number; className?: string }) {
  const m = typeMeta[type];
  const text = type === "income" ? `+${inr(value)}` : inr(value);
  return <span className={cn("font-medium tabular-nums", m.text, className)}>{text}</span>;
}

export const accountIcons: Record<AccountKind, LucideIcon> = {
  bank: Landmark,
  cash: Banknote,
  wallet: Wallet,
  giftcard: Gift,
  other: Boxes,
};
export const accountKindLabel: Record<AccountKind, string> = {
  bank: "Bank account",
  cash: "Cash",
  wallet: "Wallet",
  giftcard: "Gift card",
  other: "Other asset or liability",
};

export function AccountChip({
  kind,
  account,
  className,
}: {
  kind: AccountKind;
  account?: Pick<Account, "id" | "name">;
  className?: string;
}) {
  const Icon = accountIcons[kind];
  const artwork = account ? accountIconSource(account) : undefined;
  const darkArtwork = artwork ? accountDarkIconSource(artwork) : undefined;
  return (
    <span
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-lg",
        !artwork && "bg-teal-3 text-teal-11",
        className,
      )}
    >
      {artwork ? (
        <>
          <img
            src={artwork}
            alt=""
            aria-hidden
            draggable={false}
            className={cn("size-[72%] object-contain", darkArtwork && "account-artwork-light")}
          />
          {darkArtwork && (
            <img
              src={darkArtwork}
              alt=""
              aria-hidden
              draggable={false}
              className="account-artwork-dark size-[72%] object-contain"
            />
          )}
        </>
      ) : (
        <Icon className="size-[18px]" aria-hidden />
      )}
    </span>
  );
}

export function PersonChip({
  person,
  balance = 0,
  className,
}: {
  person: Pick<Person, "id" | "name">;
  balance?: number;
  className?: string;
}) {
  const avatarSrc = personAvatarSource(person.id);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-full text-xs font-semibold",
        balance > 0
          ? "bg-jade-3 text-jade-12"
          : balance < 0
            ? "bg-red-3 text-red-12"
            : "bg-sand-4 text-sand-11",
        className,
      )}
    >
      {avatarSrc ? (
        <img src={avatarSrc} alt="" draggable={false} className="size-full rounded-full object-cover" />
      ) : (
        person.name.trim().slice(0, 1).toUpperCase() || "?"
      )}
    </span>
  );
}

const categoryIcons: Record<string, LucideIcon> = {
  "capital good": Boxes,
  diet: Utensils,
  "expense against income": BriefcaseBusiness,
  fuel: Fuel,
  "junk food": IceCreamBowl,
  others: Shapes,
  "recurring expense": Repeat2,
  cashback: Coins,
  earnings: BriefcaseBusiness,
  "gift card discount": Gift,
  "sb interest": Percent,
  groceries: ShoppingBasket,
  healthcare: HeartPulse,
  education: GraduationCap,
  transport: CarFront,
};

/** Category identity shared across settings, entry forms, and ledger views. */
export function CategoryChip({
  category,
  className,
}: {
  category: Pick<Category, "name" | "kind">;
  className?: string;
}) {
  const artwork = categoryIconSource(category);
  const Icon =
    categoryIcons[category.name.trim().toLowerCase()] ?? (category.kind === "income" ? Coins : ReceiptText);
  return (
    <span
      aria-hidden
      className={cn(
        "inline-flex size-9 shrink-0 items-center justify-center rounded-lg",
        !artwork && (category.kind === "income" ? "bg-jade-3 text-jade-11" : "bg-red-3 text-red-11"),
        artwork && "min-h-6 min-w-6",
        className,
      )}
    >
      {artwork ? (
        <img src={artwork} alt="" aria-hidden draggable={false} className="size-full object-contain" />
      ) : (
        <Icon className="size-[55%]" />
      )}
    </span>
  );
}
