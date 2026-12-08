// Reset an existing admin's password and authenticator key. Run ON THE SERVER ONLY:
//   1. Put ADMIN_EMAIL=<the admin's email> and ADMIN_PASSWORD=<a NEW password, 12+ chars> in .env
//      (APP_SECRET must also be set in .env and must never change afterwards)
//   2. npm run reset:admin
//   3. Add the new authenticator key shown to your phone app, sign in at /caninecontrollers,
//      then delete ADMIN_PASSWORD from .env.
import fs from 'node:fs';
import path from 'node:path';
import {hashPassword,passwordValid,newOtpSecret,encryptOtp,normaliseEmail} from './security.mjs';
const envFile=path.resolve(import.meta.dirname,'..','.env');
if(fs.existsSync(envFile))process.loadEnvFile(envFile);
const {db,one,run}=await import('./db.mjs');
const email=normaliseEmail(process.env.ADMIN_EMAIL),password=process.env.ADMIN_PASSWORD;
if(!email||!email.includes('@')||!passwordValid(password)||!process.env.APP_SECRET||process.env.APP_SECRET.length<32){
 console.error('Set ADMIN_EMAIL (the existing admin), ADMIN_PASSWORD (a NEW password, 12+ characters) and APP_SECRET (32+ characters) in .env, then run again.');process.exit(1);
}
const user=one("SELECT id,role FROM users WHERE email=? AND account_type='admin'",email);
if(!user||user.role!=='admin'){console.error('No administrator with that email exists. Nothing was changed. (Check the spelling, or create one with: npm run bootstrap:admin)');process.exit(1);}
const otp=newOtpSecret();
run('UPDATE users SET password_hash=?,otp_secret=? WHERE id=?',await hashPassword(password),encryptOtp(otp,process.env.APP_SECRET),user.id);
run('DELETE FROM sessions WHERE user_id=?',user.id);
console.log('Admin password and authenticator key were reset. All old admin sessions were signed out.');
console.log('Add this NEW authenticator key to your authenticator app (delete the old entry):');
console.log(otp);
console.log(`otpauth://totp/Pet%20Paradise:${encodeURIComponent(email)}?secret=${otp}&issuer=Pet%20Paradise&digits=6&period=30`);
console.log('Now sign in at /caninecontrollers, then remove ADMIN_PASSWORD from .env.');
db.close();
