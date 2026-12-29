import { useNavigate } from "react-router-dom";
import { Plus, ChevronDown, CalendarPlus, ArrowDownLeft, Receipt } from "lucide-react";
import Button from "./DeferredButton";
import Dropdown from "./DeferredDropdown";

export default function CreateMenu() {
  const navigate = useNavigate();
  return <Dropdown label="Create" className="create-menu"
    trigger={<Button icon={Plus} className="create-button">Create<ChevronDown size={13} /></Button>}
    items={[
      { key: "booking", label: "New Booking", description: "Plan a trip for a customer", icon: CalendarPlus,
        onSelect: () => navigate("/app/bookings", { state: { openCreate: true } }) },
      { key: "payment", label: "Record Payment", description: "Collect against a booking", icon: ArrowDownLeft,
        onSelect: () => navigate("/app/payments", { state: { openRecord: true } }) },
      { key: "expense", label: "Add Expense", description: "Add a bill or vendor cost", icon: Receipt,
        onSelect: () => navigate("/app/expenses", { state: { openCreate: true } }) },
    ]} />;
}
