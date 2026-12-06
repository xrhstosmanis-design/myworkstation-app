import React from "react";

const money = new Intl.NumberFormat("el-GR",{style:"currency",currency:"EUR"});
const date = new Intl.DateTimeFormat("el-GR",{dateStyle:"short",timeZone:"Europe/Athens"});

export default function BusinessPictureExpenseCategories({entries}) {
  const groups = new Map();
  for (const entry of entries) {
    const key = entry.categoryId ?? "";
    if (!groups.has(key)) groups.set(key,{label:entry.category || "Χωρίς κατηγορία",cents:0,entries:[]});
    const group = groups.get(key);
    group.cents += Math.round(Number(entry.amount) * 100);
    group.entries.push(entry);
  }

  return <details className="business-report-details">
    <summary>Έξοδα ανά κατηγορία</summary>
    {groups.size===0&&<p>Δεν υπάρχουν καταχωρισμένα έξοδα στην επιλεγμένη περίοδο.</p>}
    {[...groups].map(([key,group])=><details key={key}>
      <summary>{group.label} · {money.format(group.cents / 100)}</summary>
      <div className="business-expense-table">
        <table>
          <thead><tr><th>Ημερομηνία</th><th>Κατάστημα</th><th>Αιτιολογία</th><th>Ποσό</th></tr></thead>
          <tbody>{group.entries.map(entry=><tr key={entry.id}>
            <td>{date.format(new Date(entry.occurredAt))}</td>
            <td>{entry.storeName || "—"}</td>
            <td>{entry.description || "—"}</td>
            <td>{money.format(Number(entry.amount))}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </details>)}
  </details>;
}
