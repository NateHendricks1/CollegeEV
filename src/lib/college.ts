type NullableNumber = number | null;

export type College = {
  id: number;
  name: string;
  displayName: string;
  city: string;
  state: string;
  control: 1 | 2 | 3 | null;
  singlePrice: boolean;

  /** Default rank: out-of-state payback. */
  rank: number | null;
  inStateRank: number | null;
  outOfStateRank: number | null;

  earnings4yr: NullableNumber;
  tuitionInState: NullableNumber;
  tuitionOutOfState: NullableNumber;
  books: NullableNumber;
  roomBoard: NullableNumber;
  otherExpenses: NullableNumber;
  livingArrangement: "on-campus" | "off-campus" | null;

  costInState: NullableNumber;
  costOutOfState: NullableNumber;
  paybackInState: number | null;
  paybackOutOfState: number | null;

  missing: Record<string, "not-reported" | "suppressed">;
  statusNote?: string;
};
