// Some phones hand over a photo with an empty or wrong type. The first bytes say
// what it really is, so read those instead of trusting file.type.
export async function photoMimeType(file){
  const header=new Uint8Array(await file.slice(0,12).arrayBuffer());
  const has=(bytes,offset=0)=>bytes.every((byte,index)=>header[offset+index]===byte);
  if(has([0xff,0xd8]))return 'image/jpeg';
  if(has([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]))return 'image/png';
  if(has([0x52,0x49,0x46,0x46])&&has([0x57,0x45,0x42,0x50],8))return 'image/webp';
  throw new Error('Επίλεξε φωτογραφίες JPG, PNG ή WebP.');
}
