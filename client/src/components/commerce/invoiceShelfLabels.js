import {isValidEan13,writeEan13LabelBatch} from "../../utils/ean13-label.js";

const money = value => Number(value).toLocaleString("el-GR",{style:"currency",currency:"EUR"});
const textCell = (row, value) => {
  const cell = row.insertCell();
  cell.textContent = value;
  return cell;
};

export function installInvoiceShelfLabels({modal,order,api,isCurrent,mayPrint}) {
  if (!mayPrint || order.awaitingInvoice || !["FINAL","INVOICED"].includes(order.status)) return;
  const document = modal.ownerDocument;
  const window = document.defaultView;
  const toolbar = modal.querySelector(".po-order-toolbar");
  const button = document.createElement("button");
  button.type = "button";
  button.textContent = "Προτεινόμενα ταμπελάκια τιμών";
  toolbar.append(button);

  const query = new URLSearchParams({storeId:order.storeId,shelfLabels:"true"});
  async function load() {
    const result = await api(`/api/purchase-orders/${encodeURIComponent(order.id)}/detail?${query}`);
    if (result.storeId !== order.storeId || !isCurrent()) throw Error("Η επιλογή καταστήματος άλλαξε.");
    return result;
  }

  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const result = await load();
      showSuggestions(result);
    } catch (error) {
      if (isCurrent()) window.alert(error.message);
    } finally {
      button.disabled = false;
    }
  });

  function showSuggestions(result) {
    const dialog = document.createElement("dialog");
    dialog.style.width = "min(850px, 94vw)";
    dialog.setAttribute("aria-label","Προτεινόμενα ταμπελάκια τιμών");
    dialog.innerHTML = `<h2>Προτεινόμενα ταμπελάκια τιμών</h2>
      <label>Εκτύπωση για <select data-label-group aria-label="Εκτύπωση για"></select></label><p data-label-count></p><p role="status"></p><div style="max-height:55vh;overflow:auto"><table>
      <thead><tr><th>Είδος</th><th>Barcode</th><th>Αιτία</th><th>Παλιά λιανική</th><th>Τρέχουσα λιανική</th><th>Επιλογή</th><th>Αντίτυπα</th></tr></thead><tbody></tbody></table></div>
      <p><button type="button" data-close>Κλείσιμο</button> <button type="button" data-preview>Προεπισκόπηση επιλεγμένων</button></p>`;
    modal.append(dialog);
    dialog.addEventListener("close",()=>dialog.remove(),{once:true});
    dialog.querySelector("[data-close]").addEventListener("click",()=>dialog.close());
    const status = dialog.querySelector("[role=status]");
    const preview = dialog.querySelector("[data-preview]");
    const body = dialog.querySelector("tbody");
    const group = dialog.querySelector("[data-label-group]");
    let displayedData = result;
    const itemsFor = (data, mode) => {
      const items = data.items ?? data.suggestions;
      return mode === "ALL" ? items : items.filter(row=>row.reason === mode);
    };
    group.addEventListener("change",()=>{ if (!busy) render(displayedData); });
    const inputs = [];
    let busy = false;

    function render(data) {
      body.replaceChildren();
      inputs.length = 0;
      displayedData = data;
      const mode = group.value || "ALL";
      group.replaceChildren();
      for (const [value,label] of [["ALL","Όλα τα είδη"],["RETAIL_CHANGED","Αλλαγές λιανικής"],["NEW_PRODUCT","Νέα είδη"]]) {
        const option = document.createElement("option");
        option.value = value;
        option.textContent = `${label} (${itemsFor(data,value).length})`;
        option.disabled = value !== "ALL" && data.status === "NO_CAPTURE";
        group.append(option);
      }
      group.value = data.status === "NO_CAPTURE" ? "ALL" : mode;
      const candidates = itemsFor(data,group.value);
      dialog.querySelector("[data-label-count]").textContent = `${candidates.length} επιλογές ετικέτας · ${new Set(candidates.map(row=>row.productId)).size} είδη`;
      status.textContent = data.status === "NO_CAPTURE" ? "Δεν υπάρχει ιστορική καταγραφή νέων ειδών ή αλλαγών λιανικής. Μπορείς να εκτυπώσεις όλα τα είδη με τις τρέχουσες τιμές."
        : data.status === "NOT_POSTED" ? "Η καταχώριση του τιμολογίου δεν έχει ολοκληρωθεί."
        : candidates.length ? "Επίλεξε έως 50 ετικέτες ανά εκτύπωση." : "Δεν υπάρχουν είδη για αυτή την επιλογή.";
      for (const candidate of candidates) {
        const {productName,barcode,reason,previousPrice,price} = candidate;
        const row = body.insertRow();
        textCell(row,productName);
        textCell(row,barcode || "—");
        textCell(row,reason === "NEW_PRODUCT" ? "Νέο είδος" : reason === "RETAIL_CHANGED" ? "Αλλαγή λιανικής" : "Είδος τιμολογίου");
        textCell(row,previousPrice == null ? "—" : money(previousPrice));
        textCell(row,price > 0 ? money(price) : "Ορίστε τιμή λιανικής");
        const selection = document.createElement("input");
        selection.type = "checkbox";
        selection.setAttribute("aria-label",`Επιλογή ${productName} ${barcode || ""}`);
        selection.disabled = !(price > 0) || !isValidEan13(barcode || "");
        selection.checked = !selection.disabled;
        selection.title = !isValidEan13(barcode || "") ? "Χρειάζεται έγκυρο EAN-13." : "";
        textCell(row,"").append(selection);
        const quantity = document.createElement("input");
        quantity.type = "number";
        quantity.min = "1";
        quantity.max = "50";
        quantity.step = "1";
        quantity.value = "1";
        quantity.disabled = selection.disabled;
        quantity.setAttribute("aria-label",`Αντίτυπα για ${productName} ${barcode || ""}`);
        textCell(row,"").append(quantity);
        inputs.push({candidate,selection,quantity});
      }
      preview.disabled = !inputs.some(({selection})=>!selection.disabled);
    }

    render(result);
    dialog.showModal();
    preview.addEventListener("click",async()=>{
      if (busy || !isCurrent()) return;
      const selected = inputs.filter(({selection})=>selection.checked&&!selection.disabled).map(({candidate,quantity})=>({candidate,count:Number(quantity.value),valid:quantity.checkValidity()}));
      const total = selected.reduce((sum,{count})=>sum + count,0);
      if (!total || total > 50 || selected.some(({valid})=>!valid)) {
        status.textContent = "Επίλεξε έγκυρο πλήθος, από 1 έως 50 ετικέτες συνολικά.";
        return;
      }
      const popup = window.open("","_blank","width=620,height=640");
      if (!popup) {
        status.textContent = "Ο browser μπλόκαρε την προεπισκόπηση.";
        return;
      }
      busy = true;
      preview.disabled = true;
      group.disabled = true;
      const selectedGroup = group.value;
      try {
        const fresh = await load();
        if (!dialog.isConnected || popup.closed) {
          popup.close();
          return;
        }
        const current = new Map(itemsFor(fresh,selectedGroup).map(row=>[`${row.productId}:${row.barcode}`,row]));
        const changed = selected.some(({candidate})=>{
          const row = current.get(`${candidate.productId}:${candidate.barcode}`);
          return !row || row.productId !== candidate.productId || row.price !== candidate.price ||
            JSON.stringify(row.unitPrice) !== JSON.stringify(candidate.unitPrice) || row.productName !== candidate.productName;
        });
        if (changed) {
          popup.close();
          render(fresh);
          status.textContent = "Οι τιμές ή τα είδη ενημερώθηκαν. Έλεγξε ξανά την επιλογή πριν εκτυπώσεις.";
          return;
        }
        const labels = selected.flatMap(({candidate,count})=>Array(count).fill(current.get(`${candidate.productId}:${candidate.barcode}`)));
        writeEan13LabelBatch(popup,labels,fresh.settings);
        // 21/12/2026: σημείωση στην παρακολούθηση ετικετών ραφιού (μόνο με την τρέχουσα τιμή· αν δεν είναι ενεργή, αγνοείται).
        const printedItems=[...new Map(labels.filter(row=>row?.barcode&&Number(row.price)>0).map(row=>[row.barcode,{barcode:row.barcode,cents:Math.round(Number(row.price)*100)}])).values()];
        if (printedItems.length && order?.storeId) api(`/api/shelf-labels/stores/${encodeURIComponent(order.storeId)}/printed`,{method:"POST",body:JSON.stringify({items:printedItems,source:"INVOICE_LABELS"})}).catch(()=>{});
      } catch (error) {
        popup.close();
        status.textContent = error.message;
      } finally {
        busy = false;
        group.disabled = false;
        preview.disabled = !inputs.some(({selection})=>!selection.disabled);
      }
    });
  }
}
