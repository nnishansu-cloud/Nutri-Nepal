import {generateAuthenticationOptions,generateRegistrationOptions,verifyAuthenticationResponse,verifyRegistrationResponse} from '@simplewebauthn/server';
import {Buffer} from 'node:buffer';

interface Actor {id:string; email:string; role:string}
interface Credential {id:string; user_id:string; public_key:string; counter:number; transports:string}
interface Challenge {purpose:string; user_id:string|null; email:string|null; challenge:string}

async function save(db:D1Database,purpose:string,challenge:string,user:string|null,email:string|null) {
  const id=crypto.randomUUID();
  await db.batch([
    db.prepare('DELETE FROM wellness_challenges WHERE id IN (SELECT id FROM wellness_challenges WHERE expires<? LIMIT 20)').bind(Date.now()),
    db.prepare('INSERT INTO wellness_challenges VALUES (?,?,?,?,?,?)').bind(id,purpose,user,email,challenge,Date.now()+300000)
  ]);
  return id;
}

export async function passkey(db:D1Database,origin:URL,actor:Actor|null,path:string,data:Record<string,unknown>) {
  const rpID=origin.hostname;
  const registration=path.startsWith('passkey-register-');
  const purpose=registration?(actor?'enroll':'register'):'login';
  if (path.endsWith('-begin')){
    if(registration){
      const email=actor?.email ?? (typeof data.email==='string'?data.email.trim().toLowerCase():'');
      if(email.length>200||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email))throw Error('Email required');
      const existing=await db.prepare('SELECT id FROM wellness_users WHERE email=?').bind(email).first<{id:string}>();
      if(!actor&&existing)throw Error('Sign in to add a passkey');
      const user=actor?.id??crypto.randomUUID();
      const keys=await db.prepare('SELECT id FROM wellness_passkeys WHERE user_id=? LIMIT 12').bind(user).all<{id:string}>();
      if(keys.results.length>=12)throw Error('Passkey limit reached');
      const options=await generateRegistrationOptions({rpID,rpName:'NutriNepal',userName:email,userID:new TextEncoder().encode(user),authenticatorSelection:{residentKey:'required',userVerification:'required'},supportedAlgorithmIDs:[-7],excludeCredentials:keys.results});
      return {id:await save(db,purpose,options.challenge,user,email),options};
    }
    const options=await generateAuthenticationOptions({rpID,userVerification:'required'});
    return {id:await save(db,purpose,options.challenge,null,null),options};
  }
  if(typeof data.id!=='string'||!data.response||typeof data.response!=='object')throw Error('Invalid passkey response');
  const challenge=await db.prepare('DELETE FROM wellness_challenges WHERE id=? AND purpose=? AND expires>? RETURNING purpose,user_id,email,challenge').bind(data.id,purpose,Date.now()).first<Challenge>();
  if(!challenge)throw Error('Passkey request expired');
  if(registration) {
    if(!challenge.user_id||!challenge.email||(actor&&challenge.user_id!==actor.id))throw Error('Invalid account');
    const verification=await verifyRegistrationResponse({response:data.response as Parameters<typeof verifyRegistrationResponse>[0]['response'],expectedChallenge:challenge.challenge,expectedOrigin:origin.origin,expectedRPID:rpID,requireUserVerification:true});
    if(!verification.verified||!verification.registrationInfo)throw Error('Passkey verification failed');
    const {credential}=verification.registrationInfo;
    const store=db.prepare('INSERT INTO wellness_passkeys VALUES(?,?,?,?,?)').bind(credential.id,challenge.user_id,Buffer.from(credential.publicKey).toString('base64'),credential.counter,JSON.stringify(credential.transports??[]));
    if(actor){await store.run();return {registered:true};}
    await db.batch([
      db.prepare('INSERT INTO wellness_users(id,email,salt,password_hash) VALUES(?,?,?,?)').bind(challenge.user_id,challenge.email,'passkey-only',Buffer.from(crypto.getRandomValues(new Uint8Array(32))).toString('hex')),
      store
    ]);
    return {user:{id:challenge.user_id,email:challenge.email,role:'user'}};
  }
  const response=data.response as Parameters<typeof verifyAuthenticationResponse>[0]['response'];
  const key=await db.prepare('SELECT * FROM wellness_passkeys WHERE id=?').bind(response.id).first<Credential>();
  if(!key)throw Error('Unknown passkey');
  const result=await verifyAuthenticationResponse({response,expectedChallenge:challenge.challenge,expectedOrigin:origin.origin,expectedRPID:rpID,requireUserVerification:true,credential:{id:key.id,counter:key.counter,publicKey:new Uint8Array(Buffer.from(key.public_key,'base64')),transports:JSON.parse(key.transports)}});
  if(!result.verified)throw Error('Passkey verification failed');
  const updated=await db.prepare('UPDATE wellness_passkeys SET counter=? WHERE id=? AND counter=?').bind(result.authenticationInfo.newCounter,key.id,key.counter).run();
  if(!updated.meta.changes)throw Error('Passkey was updated concurrently');
  const user=await db.prepare('SELECT id,email,role FROM wellness_users WHERE id=?').bind(key.user_id).first<Actor>();
  if(!user)throw Error('Unknown account');
  return {user};
}
