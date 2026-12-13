import {defineConfig} from '@playwright/test';
const origin=process.env.NN_TEST_ORIGIN??'http://localhost:8787';
const networkProxy=origin.startsWith('https:')&&process.env.HTTPS_PROXY?new URL(process.env.HTTPS_PROXY):null;
export default defineConfig({
  testDir:'tests',
  testMatch:'**/*.spec.mjs',
  workers:1,
  timeout:150000,
  expect:{timeout:22000},
  use:{baseURL:origin,actionTimeout:12000,navigationTimeout:20000,ignoreHTTPSErrors:!!networkProxy,launchOptions:{
    executablePath:process.env.NN_CHROMIUM_PATH||undefined,
    proxy:networkProxy?{server:networkProxy.origin,username:decodeURIComponent(networkProxy.username)||undefined,password:decodeURIComponent(networkProxy.password)||undefined}:undefined
  }}
});
