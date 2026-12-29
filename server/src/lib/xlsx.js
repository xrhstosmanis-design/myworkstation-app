// The one door to the Excel library. Its import build leaves out the Greek code pages that old .xls files need
// (Kiosk Manager, banks), so the full build is loaded here and shared by everyone.
import {createRequire} from 'node:module';
const XLSX=createRequire(import.meta.url)('xlsx');
export const {read,write,utils,SSF,CFB,version}=XLSX;
export default XLSX;
