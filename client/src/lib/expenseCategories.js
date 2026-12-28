// Fixed expense-category list shared by the Expense form and exports —
// mirrors how a tour operator's own ledger buckets vendor cost, kept
// separate from booking trip-type categories (see analytics.js
// categorizeBooking) since the two taxonomies answer different questions.
export const EXPENSE_CATEGORY_OPTIONS = [
  { value: "Flights", label: "Flights" },
  { value: "Hotels & Stays", label: "Hotels & Stays" },
  { value: "Transport & Cabs", label: "Transport & Cabs" },
  { value: "Visa & Documentation", label: "Visa & Documentation" },
  { value: "Guide & Activities", label: "Guide & Activities" },
  { value: "Meals", label: "Meals" },
  { value: "Insurance", label: "Insurance" },
  { value: "Marketing", label: "Marketing" },
  { value: "Office & Admin", label: "Office & Admin" },
  { value: "Salaries", label: "Salaries" },
  { value: "Bank Charges", label: "Bank Charges" },
  { value: "Other", label: "Other" },
];
