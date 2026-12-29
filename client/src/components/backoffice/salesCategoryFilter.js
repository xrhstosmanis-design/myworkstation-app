const NO_CATEGORY='__none__';
const catKey=v=>v==null||v===''?NO_CATEGORY:String(v);
export const catLabel=v=>v===NO_CATEGORY?'Χωρίς κατηγορία':v;
export function salesCategoryOptions(items,category){
 const sort=(a,b)=>catLabel(a).localeCompare(catLabel(b),'el');
 const categories=[...new Set(items.map(r=>catKey(r.categoryName)))].sort(sort);
 const subcategories=category?[...new Set(items.filter(r=>catKey(r.categoryName)===category).map(r=>catKey(r.subcategoryName)))].sort(sort):[];
 return {categories,subcategories};
}
export function filterSalesByCategory(items,category,subcategory){
 return items.filter(r=>(!category||catKey(r.categoryName)===category)&&(!subcategory||catKey(r.subcategoryName)===subcategory));
}
