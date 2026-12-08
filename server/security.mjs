import crypto from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(crypto.scrypt);
export const id = () => crypto.randomUUID();
export const randomToken = (bytes=32) => crypto.randomBytes(bytes).toString('base64url');
export const sha256 = value => crypto.createHash('sha256').update(value).digest('hex');
export const safeEq = (a,b) => {
  if (typeof a!=='string' || typeof b!=='string') return false;
  const aa=Buffer.from(a),bb=Buffer.from(b);
  return aa.length===bb.length && crypto.timingSafeEqual(aa,bb);
};
export const normaliseEmail = email => String(email||'').trim().toLowerCase();
export function passwordValid(password){return typeof password==='string' && password.length>=12 && password.length<=128;}
export async function hashPassword(password){
  const salt=randomToken(16);const hash=await scrypt(password,salt,64,{N:32768,r:8,p:1,maxmem:128*1024*1024});
  return `scrypt$32768$8$1$${salt}$${hash.toString('base64url')}`;
}
export async function verifyPassword(password, stored){
  try{
    const [algorithm,n,r,p,salt,expected]=String(stored||'').split('$');
    if(algorithm!=='scrypt'||Number(n)>32768||Number(n)<16384||Number(r)!==8||Number(p)!==1)return false;
    const hash=await scrypt(password,salt,64,{N:Number(n),r:Number(r),p:Number(p),maxmem:128*1024*1024});
    return safeEq(hash.toString('base64url'),expected);
  }catch{return false;}
}
export function makeCsrf(secret, context){const nonce=randomToken(18);return `${nonce}.${crypto.createHmac('sha256',secret).update(`${context}.${nonce}`).digest('base64url')}`;}
export function verifyCsrf(token,secret,context){const parts=String(token||'').split('.');if(parts.length!==2)return false;const expected=crypto.createHmac('sha256',secret).update(`${context}.${parts[0]}`).digest('base64url');return safeEq(expected,parts[1]);}
const chars='ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
export function base32Encode(buf){let bits=0,value=0,result='';for(const byte of buf){value=(value<<8)|byte;bits+=8;while(bits>=5){result+=chars[(value>>>(bits-=5))&31];}}if(bits>0)result+=chars[(value<<(5-bits))&31];return result;}
export function base32Decode(text){let bits=0,value=0,out=[];for(const c of String(text).toUpperCase().replace(/=|\s/g,'')){const idx=chars.indexOf(c);if(idx<0)throw Error('Invalid base32');value=(value<<5)|idx;bits+=5;if(bits>=8){out.push((value>>>(bits-=8))&255);}}return Buffer.from(out);}
export const newOtpSecret=()=>base32Encode(crypto.randomBytes(20));
function totp(secret,step){const count=Buffer.alloc(8);count.writeBigUInt64BE(BigInt(step));const hmac=crypto.createHmac('sha1',base32Decode(secret)).update(count).digest();const offset=hmac.at(-1)&15;return String((hmac.readUInt32BE(offset)&0x7fffffff)%1000000).padStart(6,'0');}
export function verifyTotp(secret,code,now=Date.now()){
 if(!/^\d{6}$/.test(String(code||'')))return false;
 const base=Math.floor(now/30000);return [-1,0,1].some(offset=>safeEq(totp(secret,base+offset),code));
}
export function encryptOtp(value,secret){const key=crypto.createHash('sha256').update(secret).digest();const iv=crypto.randomBytes(12);const cipher=crypto.createCipheriv('aes-256-gcm',key,iv);const ciphertext=Buffer.concat([cipher.update(value,'utf8'),cipher.final()]);return Buffer.concat([iv,cipher.getAuthTag(),ciphertext]).toString('base64url');}
export function decryptOtp(value,secret){if(!value)return '';const key=crypto.createHash('sha256').update(secret).digest();const bytes=Buffer.from(value,'base64url');const cipher=crypto.createDecipheriv('aes-256-gcm',key,bytes.subarray(0,12));cipher.setAuthTag(bytes.subarray(12,28));return Buffer.concat([cipher.update(bytes.subarray(28)),cipher.final()]).toString('utf8');}
export const publicUser=u=>u?({id:u.id,name:u.full_name,email:u.email,role:u.role,phone:u.phone||'',mfaEnabled:!!u.otp_secret,createdAt:u.created_at}):null;
