import assert from "node:assert/strict";
import test from "node:test";
import {videoCommandPayload} from "../src/services/jumbo-lab-video-command.js";

const approved = {storeId:"cmtpopbgo000trhb5ng9ytiru", commandType:"SNAPSHOT", jumboTest:true, cameraKey:"jumbo", payload:{streamReference:"0"}};

test("authorizes only the configured Jumbo snapshot in ΕΡΓΑΣΤΗΡΙΟ ΔΟΚΙΜΩΝ", () => {
  assert.deepEqual(videoCommandPayload(approved,"jumbo"),{streamReference:"0", jumboLabStoreId:approved.storeId});
});

test("rejects other stores, cameras, command types and disabled configuration", () => {
  for (const [command, key] of [
    [{...approved,storeId:"other"},"jumbo"],
    [{...approved,cameraKey:"other"},"jumbo"],
    [{...approved,commandType:"CLIP"},"jumbo"],
    [{...approved,jumboTest:false},"jumbo"],
    [approved,"jumbo "],
    [approved,""],
    [approved," "],
  ]) {
    assert.deepEqual(videoCommandPayload(command,key),{streamReference:"0"});
  }
});

test("removes a caller-supplied authorization marker without changing the source", () => {
  const payload = {...approved.payload,jumboLabStoreId:approved.storeId};
  assert.deepEqual(videoCommandPayload({...approved,storeId:"other",payload},"jumbo"),approved.payload);
  assert.equal(payload.jumboLabStoreId,approved.storeId);
});
