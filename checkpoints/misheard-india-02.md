# Misheard India — Checkpoint 2

**Team** Jay and Lahari  
**Track** Open Initiative  
**Project** [Misheard India](https://misheard-india.vercel.app)  
**Code** [GitHub repository](https://github.com/JAYASIMHAREDDYK/Misheard-India)

## What have we built since the blueprint?

Misheard India is live. Visitors can try nine everyday listening challenges spanning payments, rail travel, food orders, appointments, deliveries, phone numbers, shopping, school and work. The original auto pickup game adds ten clips across ten Indian languages. The homepage also offers a free speech test, blind Model Arena, Translation Drift and a session recap.

The free speech flow sends a short recording to Saaras. Sarvam 105B and Gemma 4 on Token Factory interpret the transcript independently. Sarvam Prism estimates whether their readings agree, and Bulbul speaks one interpretation back. The saved translation experiments use Sarvam Translate. These features are backed by calls in the public code.

## What did we learn?

Our most useful failure case came from a Hindi pickup message. Saaras misheard the phrase “मत आना” (“don’t come”). Sarvam 105B and Gemma 4 both chose the rejected Gate 2, while Prism scored the resulting transcript 96.3% clear. After correcting that phrase in the text, both readers declined to choose a gate. Agreement between readers could not repair the shared transcription error. That is why we show the original audio, transcript and consequence together.

In a Telugu railway example, both readers chose the intended Platform 8. A separate English translation changed the message from a future arrival into a train that had already left. Translation Drift lets visitors inspect such changes stage by stage. These are individual synthetic examples, not population-level accuracy claims.

## What are we working on next?

Lahari’s Noise Lab has been merged into the repository. It mixes the same pickup recording with simulated street traffic at controlled signal-to-noise ratios, compares outcomes and exports evidence. The `/lab/` page is not live yet as of this update, so the next step is to deploy and verify that merged release. We will also test the complete experience and prepare the final demo.

## Short Discord update

**Checkpoint 2 — Misheard India** 🛺🎙️

Our live build now has nine everyday listening challenges, a ten-language pickup game, free speech testing, Model Arena and Translation Drift. In one Hindi clip, Saaras missed “don’t,” both AI readers picked the rejected gate, and Prism rated the transcript 96.3% clear. That finding shaped the whole product. Lahari’s Noise Lab is merged and is next to deploy.

Try the current live build at https://misheard-india.vercel.app and see the work at https://github.com/JAYASIMHAREDDYK/Misheard-India.

## Submission note

The official Checkpoint 2 form or prompt has not been provided. Adapt the sections above to its exact fields before submitting. Do not claim the Noise Lab is live until `/lab/` opens publicly.
