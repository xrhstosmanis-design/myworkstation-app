import {installManagementCategoriesSuite} from "./installManagementCategoriesSuite.js";

export function installOperatorManagementSuite(api){
  installManagementCategoriesSuite(api);
  const strip=document.querySelector(".commerce-shell .commerce-hub .commerce-module-strip");
  if(!strip||strip.querySelector("[data-operator-management-launch]"))return;

  const launch=document.createElement("button");
  launch.type="button";
  launch.dataset.operatorManagementLaunch="1";
  launch.textContent="Χειριστές";
  launch.title="Άνοιγμα καρτέλας εργαζομένων και δικαιωμάτων";
  strip.appendChild(launch);
}
