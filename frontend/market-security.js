"use strict";
(function(root){
 const FORMAT="marketpilot-encrypted-backup",ITERATIONS=310000;
 const encoder=new TextEncoder(),decoder=new TextDecoder();
 function bytesToBase64(bytes){let binary="";for(let i=0;i<bytes.length;i++)binary+=String.fromCharCode(bytes[i]);return btoa(binary);}
 function base64ToBytes(value){const binary=atob(value);const out=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)out[i]=binary.charCodeAt(i);return out;}
 async function derive(password,salt,iterations){
  if(typeof password!=="string"||password.length<12)throw new Error("عبارت عبور باید حداقل ۱۲ نویسه داشته باشد.");
  const material=await root.crypto.subtle.importKey("raw",encoder.encode(password),"PBKDF2",false,["deriveKey"]);
  return root.crypto.subtle.deriveKey({name:"PBKDF2",hash:"SHA-256",salt,iterations},material,{name:"AES-GCM",length:256},false,["encrypt","decrypt"]);
 }
 async function encrypt(value,password){
  if(!root.crypto||!root.crypto.subtle)throw new Error("رمزنگاری امن در این مرورگر پشتیبانی نمی‌شود.");
  const salt=root.crypto.getRandomValues(new Uint8Array(16)),iv=root.crypto.getRandomValues(new Uint8Array(12));
  const key=await derive(password,salt,ITERATIONS);
  const plaintext=encoder.encode(JSON.stringify(value));
  const ciphertext=await root.crypto.subtle.encrypt({name:"AES-GCM",iv,tagLength:128},key,plaintext);
  return {format:FORMAT,version:1,kdf:"PBKDF2-SHA-256",iterations:ITERATIONS,cipher:"AES-256-GCM",salt:bytesToBase64(salt),iv:bytesToBase64(iv),ciphertext:bytesToBase64(new Uint8Array(ciphertext))};
 }
 async function decrypt(envelope,password){
  try{
   if(!envelope||envelope.format!==FORMAT||envelope.version!==1||envelope.kdf!=="PBKDF2-SHA-256"||envelope.cipher!=="AES-256-GCM"||envelope.iterations!==ITERATIONS)throw new Error("format");
   const salt=base64ToBytes(envelope.salt),iv=base64ToBytes(envelope.iv),ciphertext=base64ToBytes(envelope.ciphertext);
   if(salt.length!==16||iv.length!==12||ciphertext.length<17||ciphertext.length>5*1024*1024)throw new Error("size");
   const key=await derive(password,salt,ITERATIONS);
   const plaintext=await root.crypto.subtle.decrypt({name:"AES-GCM",iv,tagLength:128},key,ciphertext);
   return JSON.parse(decoder.decode(plaintext));
  }catch(error){if(error&&error.message==="عبارت عبور باید حداقل ۱۲ نویسه داشته باشد.")throw error;throw new Error("رمز اشتباه است یا فایل آسیب دیده است.");}
 }
 const api={encrypt,decrypt,FORMAT,ITERATIONS};
 root.MarketSecurity=api;
 if(typeof module!=="undefined"&&module.exports)module.exports=api;
})(typeof window!=="undefined"?window:globalThis);
