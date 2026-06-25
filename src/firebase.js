import { initializeApp } from "firebase/app";
import {
  getFirestore,
  collection,
  getDocs,
  doc,
  setDoc,
  deleteDoc,
} from "firebase/firestore";

// 👉 Dán config Firebase của bạn vào đây — xem hướng dẫn lấy config ở README.md (bước 1-2)
const firebaseConfig = {
  apiKey: "AIzaSyBnuW-kAUVcKVXJtAZp2CUGfezTcDFgbuU",
  authDomain: "studio-tui-sticker.firebaseapp.com",
  projectId: "studio-tui-sticker",
  storageBucket: "studio-tui-sticker.firebasestorage.app",
  messagingSenderId: "188002058760",
  appId: "1:188002058760:web:75c95228a83839a21407bd",
};

const app = initializeApp(firebaseConfig);
export const db = getFirestore(app);

// Lấy tất cả item trong 1 collection (vd: "bags" hoặc "stickers")
export async function fetchCollection(name) {
  const snap = await getDocs(collection(db, name));
  return snap.docs.map((d) => d.data());
}

// Lưu (thêm hoặc cập nhật) 1 item vào collection, dùng item.id làm khoá
export async function saveItem(collectionName, item) {
  await setDoc(doc(db, collectionName, item.id), item);
}

// Xoá 1 item khỏi collection theo id
export async function deleteItem(collectionName, id) {
  await deleteDoc(doc(db, collectionName, id));
}
