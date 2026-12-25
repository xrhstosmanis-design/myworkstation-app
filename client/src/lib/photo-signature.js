// The real type of a photo, from its first bytes. Phones and chat apps often save
// WebP under a .jpg name, and the server refuses a type that does not match.
export async function photoMimeType(file){
  const head=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const has=(bytes,at=0)=>bytes.every((byte,index)=>head[at+index]===byte);
  if(has([0xff,0xd8]))return 'image/jpeg';
  if(has([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))return 'image/png';
  if(has([0x52,0x49,0x46,0x46])&&has([0x57,0x45,0x42,0x50],8))return 'image/webp';
  throw new Error('Επίλεξε φωτογραφίες JPG, PNG ή WebP.');
}
