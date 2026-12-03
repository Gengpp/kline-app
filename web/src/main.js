import { createApp } from 'vue';
import ElementPlus from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';
import 'element-plus/dist/index.css';
import 'element-plus/theme-chalk/dark/css-vars.css';
import './style.css';
import App from './App.vue';
import { applyThemeToDocument, readTheme } from './utils/theme.js';

// 挂载前先把主题写到 <html>，避免首屏闪一下白/黑
applyThemeToDocument(readTheme());

createApp(App).use(ElementPlus, { locale: zhCn }).mount('#app');
