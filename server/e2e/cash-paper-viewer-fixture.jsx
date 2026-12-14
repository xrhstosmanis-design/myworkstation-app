import React from "react";
import {createRoot} from "react-dom/client";
import "../../client/src/styles.css";
import CashPosPaperReport from "../../client/src/components/cloud/CashPosPaperReport.jsx";

const canvas=document.createElement("canvas");
canvas.width=900;
canvas.height=1600;
canvas.getContext("2d").fillText("LAB 123",100,200);
const data=canvas.toDataURL().split(",")[1];
const staff=location.search.includes("staff");
window.calls=[];
async function api(url){
  window.calls.push(url);
  return {storeId:"demo",cashDay:"2026-12-13",photos:[
    {messageId:"1",filename:"demo.png",mimeType:"image/png",data}
  ]};
}
createRoot(document.getElementById("root")).render(
  <CashPosPaperReport api={api} storeId="demo" standalone staff={staff}/>
);
