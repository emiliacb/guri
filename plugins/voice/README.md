# voice

Write what you say. The microphone beside the button that sends writes in the field where your cursor is, sentence by sentence, and never sends. It is in the browser and in the window of `guri desktop`. In the browser of another computer or a phone it needs HTTPS, as the browsers ask for the microphone.

- **Your voice never leaves your computer.** [TinyASR](https://github.com/dkaraush/tinyasr) hears it there, in the browser or beside the window, also when guri is in another computer. The first person who uses it makes the computer of guri download 35 MB, once, to `voice` in its data folder. Each browser gets them from there and keeps them, and the window keeps them in `~/.guri/voice`. Nobody who does not use it downloads anything.
- **It is corrected**, if guri has a key for Haiku, with the last three messages of that conversation and the words that you corrected before. Only the text goes to the model, and only where an agent reads. "Bring back what was heard" undoes it. Without a key the text stays as it was heard.
- **Your words**: what you change before you send is kept by itself, in the conversations that an agent reads, and is in the settings of this plugin, where you can add and delete. Those words only help the model to decide: nothing is replaced by a rule.
- **It hears one language at a time**: Spanish, English, Italian or Portuguese. Choose it in the settings of this plugin.

## What it gets wrong

- It hears many technical terms in the middle of Spanish wrong, as in *pull request* or *deploy*.
- A sentence can be missing. The line over the field says "I did not catch that" when it notices.
- A word just beside a pause can be missing or be written twice, and without a pause in 18 seconds one can be cut in two.

## Licences

Nothing of this is in the repository of guri. TinyASR and its models are Apache-2.0, trained on YODAS (CC BY 3.0). What finds where somebody speaks is Silero VAD, MIT.
